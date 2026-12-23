import * as Sentry from "@sentry/react";

export function captureStep(error: unknown, step: string) {
  Sentry.withScope((scope) => {
    scope.setTag("step", step);
    Sentry.captureException(error);
  });
}
