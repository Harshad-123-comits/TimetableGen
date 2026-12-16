/**
 * Executes a Mongoose find query with .lean() and optional ?page=&limit= pagination.
 * When neither page nor limit is specified in req.query, returns the plain array
 * for backward compatibility; otherwise returns { items, total, page, limit, totalPages }.
 */
async function findWithOptionalPagination(Model, filter, req, { sort = { createdAt: -1 }, populate = [] } = {}) {
  const applyPopulate = (q) => {
    for (const p of populate) {
      if (Array.isArray(p)) q = q.populate(p[0], p[1]);
      else q = q.populate(p);
    }
    return q;
  };

  if (req?.query?.page || req?.query?.limit) {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    let query = Model.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
    query = applyPopulate(query);
    const [total, items] = await Promise.all([
      Model.countDocuments(filter),
      query.lean(),
    ]);
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  let query = Model.find(filter).sort(sort);
  query = applyPopulate(query);
  return query.lean();
}

module.exports = { findWithOptionalPagination };
