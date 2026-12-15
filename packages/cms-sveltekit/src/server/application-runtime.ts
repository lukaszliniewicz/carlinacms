import {
  createApplicationRuntime,
  type ApplicationRuntime
} from '@carlinacms/core/application-runtime';

let activeApplicationRuntime: ApplicationRuntime = createApplicationRuntime([]);

export function setServerApplicationRuntime(runtime: ApplicationRuntime) {
  activeApplicationRuntime = runtime;
}

export function getServerApplicationRuntime(): ApplicationRuntime {
  return activeApplicationRuntime;
}
