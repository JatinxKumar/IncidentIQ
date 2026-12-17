import { systemStatus } from '../services/telemetryDetection.js';
import { Router, Request, Response, NextFunction } from 'express';
import { handleTelemetry, getRecentTelemetry, streamTelemetry } from '../controllers/telemetryController.js';
import { authenticateToken } from '../middlewares/authMiddleware.js';
import { verifyAgentKey } from '../utils/agentKey.js';
import { verifyAccessToken } from '../utils/jwt.js';

const router = Router();

function authenticateAgentKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers['x-incidentiq-key'] as string | undefined;
  if (!key || !key.startsWith('iiq_')) {
    res.status(401).json({ error: 'Valid x-incidentiq-key header required' });
    return;
  }
  let verified: { repositoryId: string; userId: string } | null = null;
  try {
    verified = verifyAgentKey(key);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Agent key configuration error' });
    return;
  }
  if (!verified) {
    res.status(403).json({ error: 'Invalid agent key' });
    return;
  }
  const bodyRepoId = req.body ? req.body.repositoryId : undefined;
  if (bodyRepoId && bodyRepoId !== verified.repositoryId) {
    res.status(403).json({ error: 'Agent key is scoped to a different repository' });
    return;
  }
  (req as any).user = { id: verified.userId, role: 'agent' };
  if (!req.body) req.body = {};
  req.body.repositoryId = verified.repositoryId;
  next();
}

function authenticateStreamToken(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const headerToken = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
  const token = headerToken || queryToken;
  if (!token) {
    res.status(401).json({ error: 'Authentication token required' });
    return;
  }
  try {
    const payload = verifyAccessToken(token);
    (req as any).user = payload;
    next();
  } catch {
    res.status(403).json({ error: 'Invalid or expired token' });
  }
}

// Authenticated telemetry ingestion (dashboard/JWT clients)
router.post('/', authenticateToken, handleTelemetry);

// Agent-scoped telemetry ingestion (repository-specific agent key)
router.post('/agent', authenticateAgentKey, handleTelemetry);

// Authenticated telemetry retrieval (historical graphs)
router.get('/recent/:repositoryId', authenticateToken, getRecentTelemetry);

// Live telemetry streaming (Server-Sent Events, repository-specific)
router.get('/stream/:repositoryId', authenticateStreamToken, streamTelemetry);

router.get('/status', authenticateToken, systemStatus);

export default router;
