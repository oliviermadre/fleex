import type { FastifyInstance } from 'fastify';
import type { Container } from '../container.js';
import { TimerPulse } from '../services/timer-pulse.js';

const startTime = Date.now();

export function healthRoutes(container: Container) {
  return async function (app: FastifyInstance) {
    const pulse = new TimerPulse();
    pulse.start();
    app.addHook('onClose', async () => pulse.stop());

    app.get('/health', async () => {
      const timersFrozen = pulse.frozen();
      const tmuxAvailable = await container.tmux.isAvailable();
      return {
        status: 'ok',
        tmux: tmuxAvailable,
        timersFrozen,
        uptime: Math.floor((Date.now() - startTime) / 1000),
      };
    });
  };
}
