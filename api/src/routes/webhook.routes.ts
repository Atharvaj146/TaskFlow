import express, { Router } from 'express';
import { handleDelivery } from '../services/github.service';
import { param } from '../lib/params';

/**
 * Mounted before the global JSON parser: signature verification must run on
 * the exact raw bytes GitHub signed.
 */
const router: Router = Router();

router.post('/github/:integrationId', express.raw({ type: '*/*', limit: '2mb' }), async (req, res) => {
  const deliveryId = req.header('x-github-delivery');
  const event = req.header('x-github-event');
  if (!deliveryId || !event || !Buffer.isBuffer(req.body)) {
    return res.status(400).json({ error: 'Missing GitHub delivery headers' });
  }

  const outcome = await handleDelivery({
    integrationId: param(req, 'integrationId'),
    deliveryId,
    event,
    signature: req.header('x-hub-signature-256'),
    rawBody: req.body,
  });

  if (outcome.status === 'not_found') return res.status(404).json({ error: 'Unknown integration' });
  if (outcome.status === 'unauthorized') return res.status(401).json({ error: 'Invalid signature' });
  return res.status(200).json(outcome);
});

export default router;
