import * as Sentry from "@sentry/react";
import { PlaybackInterrupted } from "./audioPlayer";

export function captureStep(error: unknown, step: string) {
  if (error instanceof PlaybackInterrupted) return;
  Sentry.withScope((scope) => {
    scope.setTag("step", step);
    Sentry.captureException(error);
  });
}
