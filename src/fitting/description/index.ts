/** A description resolved against a recording: the engine of the describe desk. */
// [knowledge] This loads the engine, which runs in `description.worker.ts`; the page takes
// `client.ts` instead.
export { describe } from './run';
export type { DescribeRunOptions, DescriptionRun, RemarkReport, StepReport } from './run';
export type { Roll, RollNote } from './roll';
export type { Sounded } from './perform';
export type { Step } from './expand';
export { bringOut } from './bringOut';
export type { BroughtOut } from './bringOut';
