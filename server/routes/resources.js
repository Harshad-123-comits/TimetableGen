const express = require('express');
const router = express.Router();
const resourceController = require('../controllers/resourceController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const {
  resourceTypeCreateSchema,
  resourceTypeUpdateSchema,
  resourceCreateSchema,
  resourceUpdateSchema,
} = require('../utils/schemas');

// Resource Types
router.get('/types', protect, resourceController.getAllResourceTypes);
router.post('/types', protect, authorize('ADMIN', 'HOD'), validate(resourceTypeCreateSchema), resourceController.createResourceType);
router.put('/types/:id', protect, authorize('ADMIN', 'HOD'), validate(resourceTypeUpdateSchema), resourceController.updateResourceType);
router.delete('/types/:id', protect, authorize('ADMIN', 'HOD'), resourceController.deleteResourceType);

// Resources
router.get('/', protect, resourceController.getAllResources);
router.post('/', protect, authorize('ADMIN', 'HOD'), validate(resourceCreateSchema), resourceController.createResource);
router.get('/:id', protect, resourceController.getResourceById);
router.put('/:id', protect, authorize('ADMIN', 'HOD'), validate(resourceUpdateSchema), resourceController.updateResource);
router.delete('/:id', protect, authorize('ADMIN', 'HOD'), resourceController.deleteResource);

module.exports = router;
