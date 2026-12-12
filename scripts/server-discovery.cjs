'use strict';

/**
 * Find the exact server process started by the public launcher.
 * The server may move from its requested port to the next free port if another
 * process wins the bind race. Never assume the requested port is still active.
 */
async function findLaunchedServer({ getHealth, launchToken, buildId, firstPort, lastPort }) {
  if (typeof getHealth !== 'function') throw new TypeError('getHealth must be a function');
  if (!launchToken || !buildId) throw new TypeError('launchToken and buildId are required');
  if (!Number.isInteger(firstPort) || !Number.isInteger(lastPort) || firstPort < 1 || lastPort < firstPort) {
    throw new RangeError('Invalid port range');
  }

  const ports = Array.from({ length: lastPort - firstPort + 1 }, (_, index) => firstPort + index);
  const results = await Promise.all(ports.map(async port => ({ port, health: await getHealth(port) })));
  const match = results.find(({ port, health }) =>
    health?.service === 'PsychoQuiz' &&
    health?.ok === true &&
    health?.buildId === buildId &&
    health?.launchToken === launchToken &&
    Number(health?.port) === port
  );

  return match || null;
}

module.exports = { findLaunchedServer };
