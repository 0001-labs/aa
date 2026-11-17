export interface ExampleSpec {
  title?: string;
  hint?: string;
  markdown: string;
  toolbar?: boolean;
  writer?: boolean;
  source?: boolean;
  diagram?: boolean;
  ai?: boolean;
  comments?: { quote: string; author: string; body: string; resolved?: boolean }[];
  commentsPanel?: boolean;
  sourceComments?: boolean;
  readOnly?: boolean;
  placeholder?: string;
}
