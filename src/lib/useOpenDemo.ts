import { useMutation } from "convex/react";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";
import { captureStep } from "./sentry";

const openedDemos = new Set<string>();

export function useOpenDemo(demoKey: string) {
  const open = useMutation(api.demos.open);
  useEffect(() => {
    if (openedDemos.has(demoKey)) return;
    openedDemos.add(demoKey);
    open({ key: demoKey }).catch((error) => {
      openedDemos.delete(demoKey);
      captureStep(error, "open-demo");
    });
  }, [demoKey, open]);
}
