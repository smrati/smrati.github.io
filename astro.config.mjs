// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import { unified } from '@astrojs/markdown-remark';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

// https://astro.build/config
export default defineConfig({
	site: 'https://smrati.github.io',
	redirects: {
		// The Day 1 and Day 2 labs moved into their main lessons. Keep the old
		// lab URLs working so existing links and bookmarks do not break.
		'/system-design/02-day-1-labs': '/system-design/01-solution-architecture-fundamentals/#12-labs',
		'/system-design/04-day-2-labs': '/system-design/03-system-design-fundamentals/#16-labs',
		// The quick start moved from the llms section into the dedicated
		// langchain section. The old URL is still live, so keep it working.
		'/llms/langchain_quick_start': '/langchain/langchain-quick-start',
		// The graph lessons moved from the langchain section into their own
		// langgraph section. Same pages, new URLs - keep the old ones working.
		'/langchain/15-langgraph': '/langgraph/15-langgraph',
		'/langchain/16-persistence-and-hitl': '/langgraph/16-persistence-and-hitl',
		'/langchain/17-subgraphs-and-functional-api': '/langgraph/17-subgraphs-and-functional-api',
	},
	markdown: {
		processor: unified({
			remarkPlugins: [remarkMath],
			rehypePlugins: [rehypeKatex],
		}),
	},
	vite: {
		ssr: {
			noExternal: ['katex'],
		},
	},
	integrations: [
		mermaid(),
		starlight({
			title: 'Still Compiling',
			description: 'Notes on software engineering, AI, and distributed systems — measured, runnable, still compiling.',
			customCss: ['katex/dist/katex.min.css', './src/styles/quiz.css'],
			components: {
				PageTitle: './src/components/PageTitle.astro',
			},
			social: [
				{
					icon: 'github',
					label: 'GitHub',
					href: 'https://github.com/smrati/smrati.github.io',
				},
				{
					icon: 'linkedin',
					label: 'LinkedIn',
					href: 'https://www.linkedin.com/in/smrati/',
				},
			],
		sidebar: [
			{ label: 'All articles', link: '/articles/' },
				{
					label: 'Python Engineering',
					collapsed: true,
					items: [{ autogenerate: { directory: 'python' } }],
				},

				{
					label: 'Machine Learning',
					collapsed: true,
					items: [{ autogenerate: { directory: 'ml' } }],
				},
				{
					label: 'LLMs & Transformers',
					collapsed: true,
					items: [{ autogenerate: { directory: 'llms' } }],
				},
				{
					label: 'LangChain',
					collapsed: true,
					items: [{ autogenerate: { directory: 'langchain' } }],
				},
				{
					label: 'LangGraph',
					collapsed: true,
					items: [{ autogenerate: { directory: 'langgraph' } }],
				},
				{
					label: 'FastMCP',
					collapsed: true,
					items: [{ autogenerate: { directory: 'fastmcp' } }],
				},
				{
					label: 'A2A Protocol',
					collapsed: true,
					items: [{ autogenerate: { directory: 'a2a' } }],
				},
				{
					label: 'RAG & Vector Databases',
					collapsed: true,
					items: [{ autogenerate: { directory: 'rag' } }],
				},
				{
					label: 'Agentic AI & MCP',
					collapsed: true,
					items: [{ autogenerate: { directory: 'agents' } }],
				},
				{
					label: 'Kubernetes',
					collapsed: true,
					items: [{ autogenerate: { directory: 'kubernetes' } }],
				},
				{
					label: 'Helm',
					collapsed: true,
					items: [{ autogenerate: { directory: 'helm' } }],
				},
				{
					label: 'System Design',
					collapsed: true,
					items: [{ autogenerate: { directory: 'system-design' } }],
				},
				{
					label: 'Mathematics for AI',
					collapsed: true,
					items: [{ autogenerate: { directory: 'math' } }],
				},
			],
		}),
	],
});
