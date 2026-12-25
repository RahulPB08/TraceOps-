import { AppError } from "../utils/AppError.js";

function formatIssues(issues) {
  return issues.map((issue) => ({
    field: issue.path.join("."),
    message: issue.message
  }));
}

export function validate(schemas) {
  return function validationMiddleware(req, _res, next) {
    for (const target of ["params", "query", "body"]) {
      const schema = schemas[target];
      if (!schema) continue;

      const parsed = schema.safeParse(req[target]);
      if (!parsed.success) {
        return next(
          new AppError(
            400,
            "VALIDATION_ERROR",
            "Invalid request data",
            formatIssues(parsed.error.issues)
          )
        );
      }

      // Replace input with Zod-parsed data so unexpected fields/operators are stripped.
      req[target] = parsed.data;
    }

    return next();
  };
}
