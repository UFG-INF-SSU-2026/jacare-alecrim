const ReactNativeEnvironment = require('jest-expo/src/preset/nativeEnvironment.js');

/**
 * Extends jest-expo's native environment and exposes the host Node.js
 * Fetch API so integration tests can issue real HTTP requests against
 * the sibling FastAPI backend instead of using Expo's mocked fetch.
 *
 * Also tracks active timers scheduled in the test environment and clears
 * any lingering handles before teardown (e.g. react-native-gifted-charts
 * internal animation timeouts or TanStack Query refetch timers).
 */
class IntegrationTestEnvironment extends ReactNativeEnvironment {
  constructor(config, context) {
    super(config, context);
    this._activeTimeouts = new Set();
    this._activeIntervals = new Set();
  }

  async setup() {
    await super.setup();
    this.global.__NODE_FETCH_API__ = {
      fetch: globalThis.fetch,
      Request: globalThis.Request,
      Response: globalThis.Response,
      Headers: globalThis.Headers,
      AbortController: globalThis.AbortController,
      AbortSignal: globalThis.AbortSignal,
      WebSocket: globalThis.WebSocket,
      CloseEvent: globalThis.CloseEvent,
      MessageEvent: globalThis.MessageEvent,
    };

    const rawSetTimeout = this.global.setTimeout;
    const rawClearTimeout = this.global.clearTimeout;
    const rawSetInterval = this.global.setInterval;
    const rawClearInterval = this.global.clearInterval;

    this.global.setTimeout = (...args) => {
      const id = rawSetTimeout.apply(this.global, args);
      this._activeTimeouts.add(id);
      return id;
    };
    this.global.clearTimeout = (id) => {
      this._activeTimeouts.delete(id);
      return rawClearTimeout.call(this.global, id);
    };
    this.global.setInterval = (...args) => {
      const id = rawSetInterval.apply(this.global, args);
      this._activeIntervals.add(id);
      return id;
    };
    this.global.clearInterval = (id) => {
      this._activeIntervals.delete(id);
      return rawClearInterval.call(this.global, id);
    };
  }

  async teardown() {
    for (const id of this._activeTimeouts) {
      globalThis.clearTimeout(id);
    }
    for (const id of this._activeIntervals) {
      globalThis.clearInterval(id);
    }
    this._activeTimeouts.clear();
    this._activeIntervals.clear();
    await super.teardown();
  }
}

module.exports = IntegrationTestEnvironment;
module.exports.TestEnvironment = IntegrationTestEnvironment;
