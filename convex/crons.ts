import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("remove old demos", { hours: 1 }, internal.demos.removeOld, {});

export default crons;
