function isOwnFaculty(user, facultyId) {
  if (!user || user.role !== 'FACULTY') return true;
  return Boolean(user.facultyId && String(user.facultyId) === String(facultyId));
}

module.exports = { isOwnFaculty };
