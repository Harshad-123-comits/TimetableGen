const Resource = require('../models/Resource');
const ResourceType = require('../models/ResourceType');
const { findWithOptionalPagination } = require('../utils/pagination');

// --- Resource Types ---

exports.getAllResourceTypes = async (req, res, next) => {
  try {
    const types = await findWithOptionalPagination(ResourceType, {}, req, { sort: { name: 1 } });
    res.json(types);
  } catch (error) {
    return next(error);
  }
};

exports.createResourceType = async (req, res, next) => {
  try {
    const newType = new ResourceType(req.body);
    const savedType = await newType.save();
    res.status(201).json(savedType);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

exports.updateResourceType = async (req, res, next) => {
  try {
    const updatedType = await ResourceType.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
    if (!updatedType) return res.status(404).json({ message: 'Resource type not found' });
    res.json(updatedType);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

exports.deleteResourceType = async (req, res, next) => {
  try {
    // Check if any resources are using this type
    const resourceCount = await Resource.countDocuments({ resourceTypeId: req.params.id });
    if (resourceCount > 0) {
      return res.status(400).json({ message: 'Cannot delete resource type currently in use by resources' });
    }
    
    const deletedType = await ResourceType.findByIdAndDelete(req.params.id);
    if (!deletedType) return res.status(404).json({ message: 'Resource type not found' });
    res.json({ message: 'Resource type deleted successfully' });
  } catch (error) {
    return next(error);
  }
};


// --- Resources ---

exports.getAllResources = async (req, res, next) => {
  try {
    const filters = { isActive: true };
    if (req.query.category) filters.resourceCategory = req.query.category;
    if (req.query.typeId) filters.resourceTypeId = req.query.typeId;

    const resources = await findWithOptionalPagination(Resource, filters, req, {
      sort: { name: 1 },
      populate: ['resourceTypeId', 'departmentId', 'equipmentIds'],
    });
    res.json(resources);
  } catch (error) {
    return next(error);
  }
};

exports.getResourceById = async (req, res, next) => {
  try {
    const resource = await Resource.findById(req.params.id)
      .populate('resourceTypeId')
      .populate('departmentId')
      .populate('equipmentIds')
      .lean();
    if (!resource) return res.status(404).json({ message: 'Resource not found' });
    res.json(resource);
  } catch (error) {
    return next(error);
  }
};

exports.createResource = async (req, res, next) => {
  try {
    const newResource = new Resource(req.body);
    const savedResource = await newResource.save();
    res.status(201).json(savedResource);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

exports.updateResource = async (req, res, next) => {
  try {
    const updatedResource = await Resource.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
    if (!updatedResource) return res.status(404).json({ message: 'Resource not found' });
    res.json(updatedResource);
  } catch (error) {
    error.statusCode = error.statusCode || 400;
    return next(error);
  }
};

exports.deleteResource = async (req, res, next) => {
  try {
    const deletedResource = await Resource.findByIdAndDelete(req.params.id);
    if (!deletedResource) return res.status(404).json({ message: 'Resource not found' });
    res.json({ message: 'Resource deleted successfully' });
  } catch (error) {
    return next(error);
  }
};
