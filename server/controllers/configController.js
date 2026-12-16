const mongoose = require('mongoose');
const CollegeConfig = require('../models/CollegeConfig');
const { validateTimetableConfig } = require('../utils/validation');

const stabilizeSubdocs = (incoming = [], existing = []) => {
  const byId = new Map();
  const byName = new Map();
  for (const item of existing) {
    const stableId = item.id || (item._id ? item._id.toString() : null);
    if (stableId) byId.set(stableId, item);
    if (item._id) byId.set(item._id.toString(), item);
    if (item.name) byName.set(item.name, item);
  }
  return incoming.map((item) => {
    const matched =
      (item.id && byId.get(item.id)) ||
      (item._id && byId.get(item._id.toString())) ||
      (item.name && byName.get(item.name));
    const stableId =
      item.id ||
      matched?.id ||
      (matched?._id ? matched._id.toString() : null) ||
      (item._id ? item._id.toString() : null) ||
      new mongoose.Types.ObjectId().toString();
    return {
      ...item,
      _id: matched?._id || item._id || new mongoose.Types.ObjectId(),
      id: stableId,
    };
  });
};

exports.getCollegeConfig = async (_req, res) => {
  try {
    const config = await CollegeConfig.findOne({ isActive: true });
    if (!config) {
      return res.status(200).json(null);
    }
    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateCollegeConfig = async (req, res) => {
  try {
    const { name, workingDays, collegeStartTime, collegeEndTime, periods, breaks, daySchedules } = req.body;

    try {
      validateTimetableConfig(collegeStartTime, collegeEndTime, periods || [], breaks || []);
    } catch (validationError) {
      return res.status(400).json({ message: validationError.message });
    }

    let config = await CollegeConfig.findOne({ isActive: true });

    const stabilizedPeriods = stabilizeSubdocs(periods || [], config?.periods || []);
    const stabilizedBreaks = stabilizeSubdocs(breaks || [], config?.breaks || []);

    if (config) {
      config.name = name;
      config.workingDays = workingDays;
      config.collegeStartTime = collegeStartTime;
      config.collegeEndTime = collegeEndTime;
      config.periods = stabilizedPeriods;
      config.breaks = stabilizedBreaks;
      if (daySchedules !== undefined) config.daySchedules = daySchedules;
      await config.save();
    } else {
      config = await CollegeConfig.create({
        name,
        workingDays,
        collegeStartTime,
        collegeEndTime,
        periods: stabilizedPeriods,
        breaks: stabilizedBreaks,
        daySchedules: daySchedules || [],
      });
    }

    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
