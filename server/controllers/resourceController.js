const Resource = require('../models/Resource');
const ResourceType = require('../models/ResourceType');
const { findWithOptionalPagination } = require('../utils/pagination');

// --- Resource Types ---

exports.getAllResourceTypes = async (req, res) => {
  try {
    const types = await findWithOptionalPagination(ResourceType, {}, req, { sort: { name: 1 } });
    res.json(types);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching resource types', error: error.message });
  }
};

exports.createResourceType = async (req, res) => {
  try {
    const newType = new ResourceType(req.body);
    const savedType = await newType.save();
    res.status(201).json(savedType);
  } catch (error) {
    res.status(400).json({ message: 'Error creating resource type', error: error.message });
  }
};

exports.updateResourceType = async (req, res) => {
  try {
    const updatedType = await ResourceType.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
    if (!updatedType) return res.status(404).json({ message: 'Resource type not found' });
    res.json(updatedType);
  } catch (error) {
    res.status(400).json({ message: 'Error updating resource type', error: error.message });
  }
};

exports.deleteResourceType = async (req, res) => {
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
    res.status(500).json({ message: 'Error deleting resource type', error: error.message });
  }
};


// --- Resources ---

exports.getAllResources = async (req, res) => {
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
    res.status(500).json({ message: 'Error fetching resources', error: error.message });
  }
};

exports.getResourceById = async (req, res) => {
  try {
    const resource = await Resource.findById(req.params.id)
      .populate('resourceTypeId')
      .populate('departmentId')
      .populate('equipmentIds')
      .lean();
    if (!resource) return res.status(404).json({ message: 'Resource not found' });
    res.json(resource);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching resource', error: error.message });
  }
};

exports.createResource = async (req, res) => {
  try {
    const newResource = new Resource(req.body);
    const savedResource = await newResource.save();
    res.status(201).json(savedResource);
  } catch (error) {
    res.status(400).json({ message: 'Error creating resource', error: error.message });
  }
};

exports.updateResource = async (req, res) => {
  try {
    const updatedResource = await Resource.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
    if (!updatedResource) return res.status(404).json({ message: 'Resource not found' });
    res.json(updatedResource);
  } catch (error) {
    res.status(400).json({ message: 'Error updating resource', error: error.message });
  }
};

exports.deleteResource = async (req, res) => {
  try {
    const deletedResource = await Resource.findByIdAndDelete(req.params.id);
    if (!deletedResource) return res.status(404).json({ message: 'Resource not found' });
    res.json({ message: 'Resource deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: 'Error deleting resource', error: error.message });
  }
};
