const Equipment = require('../models/Equipment');
const { findWithOptionalPagination } = require('../utils/pagination');

// Get all equipment
exports.getAllEquipment = async (req, res, next) => {
  try {
    const equipment = await findWithOptionalPagination(Equipment, {}, req, { sort: { name: 1 } });
    res.json(equipment);
  } catch (error) {
    return next(error);
  }
};

// Get single equipment
exports.getEquipmentById = async (req, res, next) => {
  try {
    const equipment = await Equipment.findById(req.params.id).lean();
    if (!equipment) return res.status(404).json({ message: 'Equipment not found' });
    res.json(equipment);
  } catch (error) {
    return next(error);
  }
};

// Create equipment
exports.createEquipment = async (req, res, next) => {
  try {
    const newEquipment = new Equipment(req.body);
    const savedEquipment = await newEquipment.save();
    res.status(201).json(savedEquipment);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

// Update equipment
exports.updateEquipment = async (req, res, next) => {
  try {
    const updatedEquipment = await Equipment.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
    if (!updatedEquipment) return res.status(404).json({ message: 'Equipment not found' });
    res.json(updatedEquipment);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

// Delete equipment
exports.deleteEquipment = async (req, res, next) => {
  try {
    const deletedEquipment = await Equipment.findByIdAndDelete(req.params.id);
    if (!deletedEquipment) return res.status(404).json({ message: 'Equipment not found' });
    res.json({ message: 'Equipment deleted successfully' });
  } catch (error) {
    return next(error);
  }
};
