// Keep the framework package import lazy so Node 22 entrypoint tests can load
// non-App-Router Worker branches without resolving Vinext's virtual modules.
let appPromise;

function app() {
  appPromise ||= import("vinext/server/app-router-entry").then((module) => module.default);
  return appPromise;
}

const vinextAppEntry = {
  async fetch(...args) {
    return (await app()).fetch(...args);
  },
};

export default vinextAppEntry;
