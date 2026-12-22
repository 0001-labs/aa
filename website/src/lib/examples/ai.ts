import type { ExampleSpec } from '../example';

export default {
  'ai-correct': {
    ai: true,
    title: 'Corrected as you write',
    hint: 'Press Enter at the end, write a sentence with a word misspelt, then pause or move to another line. ⌘Z gives back what you wrote.',
    markdown: 'The words already here are left as they are: only what you type is corrected.',
  },
} satisfies Record<string, ExampleSpec>;
