const express = require('express');
const router = express.Router();
const resourceController = require('../controllers/resourceController');

// Resource Types
router.get('/types', resourceController.getAllResourceTypes);
router.post('/types', resourceController.createResourceType);
router.put('/types/:id', resourceController.updateResourceType);
router.delete('/types/:id', resourceController.deleteResourceType);

// Resources
router.get('/', resourceController.getAllResources);
router.post('/', resourceController.createResource);
router.get('/:id', resourceController.getResourceById);
router.put('/:id', resourceController.updateResource);
router.delete('/:id', resourceController.deleteResource);

module.exports = router;
