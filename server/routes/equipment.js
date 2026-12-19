const express = require('express');
const router = express.Router();
const equipmentController = require('../controllers/equipmentController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validate } = require('../middleware/validateMiddleware');
const { validateObjectId } = require('../middleware/validateObjectId');
const { equipmentCreateSchema, equipmentUpdateSchema } = require('../utils/schemas');

router.param('id', validateObjectId('id'));

router.get('/', protect, equipmentController.getAllEquipment);
router.post('/', protect, authorize('ADMIN'), validate(equipmentCreateSchema), equipmentController.createEquipment);
router.get('/:id', protect, equipmentController.getEquipmentById);
router.put('/:id', protect, authorize('ADMIN'), validate(equipmentUpdateSchema), equipmentController.updateEquipment);
router.delete('/:id', protect, authorize('ADMIN'), equipmentController.deleteEquipment);

module.exports = router;
