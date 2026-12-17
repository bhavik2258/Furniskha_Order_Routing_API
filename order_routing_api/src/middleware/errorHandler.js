const {
  ValidationError,
  NotFoundError,
  ConflictError,
} = require('../errors');

function errorHandler(error, req, res, next) {
  if (error instanceof ValidationError) {
    const body = { error: error.message, details: error.details };
    if (error.duplicateIds) body.duplicateIds = error.duplicateIds;
    return res.status(422).json(body);
  }
  if (error instanceof NotFoundError) {
    return res.status(404).json({ error: error.message });
  }
  if (error instanceof ConflictError) {
    return res.status(409).json({ error: error.message });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON' });
  }

  console.error(error);
  return res.status(500).json({ error: 'Internal server error' });
}

module.exports = { errorHandler };
