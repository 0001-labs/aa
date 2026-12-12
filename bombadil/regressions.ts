import { always, actions } from "@antithesishq/bombadil";
import type { ActionTemplate } from "@antithesishq/bombadil/browser";
import { expect, finish, page, reset } from "./actions.ts";
import { SCENARIOS } from "./scenarios.ts";
export { noUncaughtExceptions, noConsoleErrors } from "@antithesishq/bombadil/browser/defaults/properties";

const STEPS: ActionTemplate[] = SCENARIOS.flatMap(scenario => [reset(scenario.doc), ...scenario.steps, "Wait" as ActionTemplate, expect(scenario.name, scenario.expect)]);
let next = 0;

export const regressions_done = always(() => !page.current.done);
export const script = actions((): ActionTemplate[] => [next < STEPS.length ? STEPS[next++] : finish()]).when(() => page.current.ready);
