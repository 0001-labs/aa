import { always, actions } from "@antithesishq/bombadil";
import type { ActionTemplate } from "@antithesishq/bombadil/browser";
import { expect, finish, page } from "./actions.ts";
import { STEPS } from "./replay-steps.ts";

const SCRIPT: ActionTemplate[] = [...STEPS, "Wait", expect("replay", "aa.check(); return !aa.problems.length || JSON.stringify(aa.problems)")];
let next = 0;

export const regressions_done = always(() => !page.current.done);
export const script = actions((): ActionTemplate[] => [next < SCRIPT.length ? SCRIPT[next++] : finish()]).when(() => page.current.ready);
