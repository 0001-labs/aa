/** @jsxImportSource @0001-labs/docs-kit */
import { type Ctx } from '@0001-labs/docs-kit/jsx-runtime';
import DocPage from '@0001-labs/docs-kit/layout/DocPage';
import Head from './components/Head';
import Header from './components/Header';
import MarkdownContent from './components/MarkdownContent';
import PageFrame from './components/PageFrame';
import Sidebar from './components/Sidebar';
import TwoColumnContent from './components/TwoColumnContent';

export default function AaDocPage(ctx: Ctx) {
  return <DocPage components={{ Head, Header, Sidebar, PageFrame, TwoColumnContent, MarkdownContent }}>{ctx.props.children}</DocPage>;
}
