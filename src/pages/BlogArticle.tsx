import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n';
import { Calendar, ArrowLeft, ArrowRight, Share2, Link, Check } from 'lucide-react';
import type { PublicBlogArticle } from '../types';

interface BlogArticleProps {
  slug: string;
  onPageChange: (pageName: string, params?: any) => void;
}

export default function BlogArticle({ slug, onPageChange }: BlogArticleProps) {
  const [post, setPost] = useState<PublicBlogArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);
  const { t, dir, lang } = useTranslation();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setNotFound(false);
      try {
        const res = await fetch(`/api/blog/posts/${encodeURIComponent(slug)}?lang=${encodeURIComponent(lang)}`);
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error('Failed to load');
        const data = await res.json();
        if (!cancelled) setPost(data);
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [slug, lang]);

  useEffect(() => {
    if (post) {
      document.title = `${post.title} | ccjaouhara`;
    }
  }, [post]);

  if (loading) return <div className="max-w-4xl mx-auto px-4 py-32 text-center text-stone-400">{t('blog.loading') || 'Loading...'}</div>;

  if (notFound || !post) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-32 text-center" dir={dir}>
        <h1 className="text-4xl font-serif italic text-stone-900 mb-6">{t('blogArticle.notFound')}</h1>
        <p className="text-stone-500 font-sans font-light mb-10">{t('blogArticle.notFoundDesc')}</p>
        <button onClick={() => onPageChange('blog')} className="cursor-pointer inline-flex items-center gap-2 bg-stone-900 text-white text-[10px] uppercase tracking-[0.2em] px-8 py-4 font-semibold hover:bg-champagne-500 transition-colors">
          {dir === 'rtl' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}
          {t('blogArticle.backToBlog')}
        </button>
      </div>
    );
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-24 md:pt-4 md:pb-32 animate-fade-in" dir={dir}>
      <button onClick={() => onPageChange('blog')} className="cursor-pointer inline-flex items-center gap-2 text-[10px] font-sans uppercase tracking-[0.2em] text-stone-500 hover:text-stone-900 transition-colors mb-12 group">
        {dir === 'rtl' ? <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /> : <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />}
        {t('blogArticle.backToBlog')}
      </button>
      <div className="mb-10">
        <span className="text-champagne-600 text-[10px] font-bold uppercase tracking-[0.3em] font-sans block mb-6">{post.categoryLabel}</span>
        <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-serif italic text-stone-900 leading-[1.15] tracking-tight mb-8">{post.title}</h1>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[10px] font-sans tracking-widest text-stone-400 uppercase pb-10 border-b border-champagne-100">
          <span className="flex items-center gap-2 text-stone-700 font-semibold"><Calendar size={13} />{new Date(post.publishedAt).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' })}</span>
        </div>
      </div>
      <div className="aspect-16/10 overflow-hidden bg-stone-100 mb-14 md:mb-16">
        <img src={post.coverImageUrl} alt={post.coverImageAlt || post.title} className="w-full h-full object-cover" />
      </div>
      <div className="blog-article-content prose prose-stone max-w-none font-sans text-stone-600 leading-[2] text-[15px] md:text-base font-light" dangerouslySetInnerHTML={{ __html: post.contentHtml }} />
      <div className="mt-16 pt-10 border-t border-champagne-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="flex flex-wrap gap-2">
          {post.tags.map((tag) => (<span key={tag} className="text-[9px] font-sans uppercase tracking-widest text-stone-500 bg-stone-50 border border-stone-200 px-3 py-1.5">#{tag}</span>))}
        </div>
        <div className="flex items-center gap-4">
          <button onClick={handleCopyLink} className="cursor-pointer flex items-center gap-2 text-[10px] font-sans uppercase tracking-widest text-stone-500 hover:text-stone-900 transition-colors border border-stone-200 px-4 py-2.5">
            {copied ? <><Check size={14} className="text-green-600" />{t('blogArticle.linkCopied')}</> : <><Link size={14} />{t('blogArticle.copyLink')}</>}
          </button>
        </div>
      </div>
    </div>
  );
}