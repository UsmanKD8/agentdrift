import fs from 'node:fs';
import path from 'node:path';

export const CONFIG_FILE = '.agentdrift.json';

const isStringList = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
const CHECKS = {
  ignore: [isStringList, 'a list of paths'],
  disable: [isStringList, 'a list of rules'],
  strict: [(value) => typeof value === 'boolean', 'true or false'],
};

/** Read `.agentdrift.json`. A typo in it is an error, because it would silently turn checks on or off. */
export function loadConfig(root) {
  const defaults = { ignore: [], disable: [], strict: false };
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) return defaults;
  let config;
  try {
    config = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${error.message}`);
  }
  if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error(`${CONFIG_FILE} must contain an object`);
  for (const [key, value] of Object.entries(config)) {
    if (!Object.hasOwn(CHECKS, key)) throw new Error(`${CONFIG_FILE}: unknown setting "${key}"`);
    const [valid, expected] = CHECKS[key];
    if (!valid(value)) throw new Error(`${CONFIG_FILE}: "${key}" must be ${expected}`);
  }
  return { ...defaults, ...config };
}
