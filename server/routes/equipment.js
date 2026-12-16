const express = require('express');
const router = express.Router();
const equipmentController = require('../controllers/equipmentController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { equipmentCreateSchema, equipmentUpdateSchema } = require('../utils/schemas');

router.get('/', protect, equipmentController.getAllEquipment);
router.post('/', protect, authorize('ADMIN', 'HOD'), validate(equipmentCreateSchema), equipmentController.createEquipment);
router.get('/:id', protect, equipmentController.getEquipmentById);
router.put('/:id', protect, authorize('ADMIN', 'HOD'), validate(equipmentUpdateSchema), equipmentController.updateEquipment);
router.delete('/:id', protect, authorize('ADMIN', 'HOD'), equipmentController.deleteEquipment);

module.exports = router;
