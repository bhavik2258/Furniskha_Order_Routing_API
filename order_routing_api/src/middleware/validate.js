const { ValidationError } = require('../errors');

function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      }));
      return next(new ValidationError(details));
    }
    req.validatedBody = result.data;
    next();
  };
}

module.exports = { validate };
