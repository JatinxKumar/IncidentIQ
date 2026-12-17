import express from 'express';
import {
    listRepositories,
    connectRepository,
    disconnectRepository,
    getGitHubStatus,
    connectGitHubAccount,
    disconnectGitHubAccount,
    discoverGitHubRepositories,
    getLiveRepositoryDetails,
    getRepositoryTimeline,
    startRepositoryMonitoring,
    stopRepositoryMonitoring,
    generateRepositoryAgentKey,
    connectGitHubOAuth,
    githubOAuthCallback
} from '../controllers/repositoryController.js';
import { authenticateToken } from '../middlewares/authMiddleware.js';

const router = express.Router();

// Public OAuth callback (state-validated)
router.get('/github/oauth/callback', githubOAuthCallback);

// All other repository routes require authentication
router.use(authenticateToken);

// GitHub Connection state & discovery endpoints
router.get('/status', getGitHubStatus);
router.get('/github/oauth/connect', connectGitHubOAuth);
router.post('/github/connect', connectGitHubAccount);
router.post('/github/disconnect', disconnectGitHubAccount);
router.get('/github/discover', discoverGitHubRepositories);
router.get('/github/details', getLiveRepositoryDetails);
router.get('/timeline', getRepositoryTimeline);

// Local Database Repository management endpoints
router.get('/', listRepositories);
router.post('/', connectRepository);
router.delete('/:id', disconnectRepository);
router.post('/:id/monitoring/start', startRepositoryMonitoring);
router.post('/:id/monitoring/stop', stopRepositoryMonitoring);
router.post('/:id/agent-key', generateRepositoryAgentKey);

export default router;
