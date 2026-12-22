/**
 * gas-bridge.js — Drop-in google.script.run compatibility layer for GitHub Pages.
 * Routes all original ANON-Dashboard Index.html RPC calls to ApiRouter.gs via fetch()
 * using text/plain POST bodies (avoids CORS preflight on Google Apps Script).
 */
(function () {
  'use strict';

  var APPS_SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec(?:\?.*)?$/;

  function resolveEndpointUrl() {
    var candidates = [
      window.__ANON_APPS_SCRIPT_URL__,
      (function () {
        try {
          return window.parent && window.parent !== window
            ? window.parent.__ANON_APPS_SCRIPT_URL__
            : '';
        } catch (e) {
          return '';
        }
      })(),
    ];
    for (var i = 0; i < candidates.length; i++) {
      var u = String(candidates[i] || '').trim();
      if (u && APPS_SCRIPT_URL_RE.test(u)) return u;
    }
    return '';
  }

  function buildPayload(action, rawArgs) {
    if (action === 'loginWithApiKey') {
      return { action: action, token: '', args: rawArgs };
    }
    if (action === 'handleMemberRequest') {
      var obj = rawArgs[0] && typeof rawArgs[0] === 'object' ? rawArgs[0] : {};
      return { action: action, token: String(obj.token || ''), args: [obj] };
    }
    var token = rawArgs.length > 0 ? String(rawArgs[0] || '') : '';
    return { action: action, token: token, args: rawArgs.slice(1) };
  }

  function notifyParent(status, message) {
    try {
      if (window.parent && window.parent !== window && typeof window.parent.__ANON_BRIDGE_STATUS__ === 'function') {
        window.parent.__ANON_BRIDGE_STATUS__(status, message || '');
      }
    } catch (e) {}
  }

  function invokeGas(action, rawArgs, onSuccess, onFailure, userObject) {
    var endpoint = resolveEndpointUrl();
    if (!endpoint) {
      var missingErr = new Error(
        'Paste your Apps Script Web App URL (ending in /exec) into the top bar first.'
      );
      notifyParent('error', missingErr.message);
      if (typeof onFailure === 'function') {
        window.setTimeout(function () { onFailure(missingErr, userObject); }, 0);
      }
      return;
    }

    var payload = buildPayload(action, rawArgs);
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timerId = controller
      ? window.setTimeout(function () { controller.abort(); }, 60000)
      : null;

    var clearTimer = function () {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    var fetchOpts = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    };
    if (controller) fetchOpts.signal = controller.signal;

    fetch(endpoint, fetchOpts)
      .then(function (res) {
        if (!res.ok) {
          throw new Error('Apps Script returned HTTP ' + res.status + '. Check deployment access ("Anyone").');
        }
        return res.text();
      })
      .then(function (text) {
        clearTimer();
        var envelope;
        try {
          envelope = JSON.parse(text);
        } catch (e) {
          throw new Error(
            'Received HTML instead of JSON from Apps Script. Make sure ApiRouter.gs is deployed as a New version with access set to "Anyone".'
          );
        }

        if (!envelope || typeof envelope !== 'object' || !('ok' in envelope)) {
          if (envelope && envelope.success === false && /unauthorized/i.test(String(envelope.message || ''))) {
            throw new Error(
              'Your /exec URL is still running the old doPost(e). Delete doPost(e) from Code.gs (lines 2312–2325), add ApiRouter.gs, and deploy a New version.'
            );
          }
          var preview = String(text || '').replace(/\s+/g, ' ').slice(0, 120);
          throw new Error(
            'Unexpected response from Apps Script (' + (preview || 'empty') + '). Verify ApiRouter.gs replaced doPost(e).'
          );
        }

        if (!envelope.ok) {
          var apiErr = new Error(envelope.error || 'Request failed.');
          if (envelope.expired) apiErr.expired = true;
          throw apiErr;
        }

        notifyParent('ok', '');
        if (typeof onSuccess === 'function') {
          onSuccess(envelope.data, userObject);
        }
      })
      .catch(function (err) {
        clearTimer();
        var isTimeout = err && err.name === 'AbortError';
        var errorObj = isTimeout
          ? new Error('Timed out waiting for Apps Script (60s). Heavy tabs like Overview or Faction Goal can take longer on a cold cache — please try Refresh again.')
          : (err instanceof Error ? err : new Error(String(err || 'Request failed.')));
        notifyParent('error', errorObj.message);
        if (typeof onFailure === 'function') {
          onFailure(errorObj, userObject);
        } else {
          console.error('[gas-bridge]', action, errorObj.message);
        }
      });
  }

  function makeRunner(state) {
    var cfg = {
      onSuccess: state.onSuccess || null,
      onFailure: state.onFailure || null,
      userObject: state.userObject,
    };

    var target = {
      withSuccessHandler: function (fn) {
        return makeRunner({ onSuccess: fn, onFailure: cfg.onFailure, userObject: cfg.userObject });
      },
      withFailureHandler: function (fn) {
        return makeRunner({ onSuccess: cfg.onSuccess, onFailure: fn, userObject: cfg.userObject });
      },
      withUserObject: function (obj) {
        return makeRunner({ onSuccess: cfg.onSuccess, onFailure: cfg.onFailure, userObject: obj });
      },
    };

    return new Proxy(target, {
      get: function (obj, prop) {
        if (typeof prop === 'symbol' || prop === 'then' || prop === 'toJSON') return undefined;
        if (Object.prototype.hasOwnProperty.call(obj, prop)) {
          return obj[prop];
        }
        return function () {
          var args = Array.prototype.slice.call(arguments);
          invokeGas(String(prop), args, cfg.onSuccess, cfg.onFailure, cfg.userObject);
        };
      },
    });
  }

  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = makeRunner({});
})();
