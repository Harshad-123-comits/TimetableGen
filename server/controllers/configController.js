const CollegeConfig = require('../models/CollegeConfig');
const { validateTimetableConfig } = require('../utils/validation');

exports.getCollegeConfig = async (req, res) => {
  try {
    let config = await CollegeConfig.findOne({ isActive: true });
    if (!config) {
      // Return empty default if none exists
      return res.status(200).json(null);
    }
    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateCollegeConfig = async (req, res) => {
  try {
    const { name, workingDays, collegeStartTime, collegeEndTime, periods, breaks } = req.body;

    // Validate times and overlaps
    try {
      validateTimetableConfig(collegeStartTime, collegeEndTime, periods || [], breaks || []);
    } catch (validationError) {
      return res.status(400).json({ message: validationError.message });
    }

    let config = await CollegeConfig.findOne({ isActive: true });
    
    if (config) {
      config.name = name;
      config.workingDays = workingDays;
      config.collegeStartTime = collegeStartTime;
      config.collegeEndTime = collegeEndTime;
      config.periods = periods;
      config.breaks = breaks;
      await config.save();
    } else {
      config = await CollegeConfig.create({
        name,
        workingDays,
        collegeStartTime,
        collegeEndTime,
        periods,
        breaks
      });
    }

    res.status(200).json(config);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
