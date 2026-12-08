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
			title: 'Engineering Notes',
			description: 'Exploring software engineering, AI and distributed systems',
			customCss: ['katex/dist/katex.min.css', './src/styles/quiz.css'],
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
					items: [{ autogenerate: { directory: 'python' } }],
				},

				{
					label: 'Machine Learning',
					items: [{ autogenerate: { directory: 'ml' } }],
				},
				{
					label: 'LLMs & Transformers',
					items: [{ autogenerate: { directory: 'llms' } }],
				},
				{
					label: 'LangChain',
					items: [{ autogenerate: { directory: 'langchain' } }],
				},
				{
					label: 'LangGraph',
					items: [{ autogenerate: { directory: 'langgraph' } }],
				},
				{
					label: 'RAG & Vector Databases',
					items: [{ autogenerate: { directory: 'rag' } }],
				},
				{
					label: 'Agentic AI & MCP',
					items: [{ autogenerate: { directory: 'agents' } }],
				},
				{
					label: 'Kubernetes',
					items: [{ autogenerate: { directory: 'kubernetes' } }],
				},
				{
					label: 'Helm',
					items: [{ autogenerate: { directory: 'helm' } }],
				},
				{
					label: 'System Design',
					items: [{ autogenerate: { directory: 'system-design' } }],
				},
				{
					label: 'Mathematics for AI',
					items: [{ autogenerate: { directory: 'math' } }],
				},
			],
		}),
	],
});
