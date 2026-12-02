import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n';
import { Calendar, ArrowLeft, ArrowRight, Link, Check, Clock } from 'lucide-react';
import { staticBlogArticles } from '../data/staticBlogArticles';
import { blogCanonicalUrl } from '../blog/seo';

interface BlogArticleProps {
  slug: string;
  onPageChange: (pageName: string, params?: any) => void;
}

const FALLBACK_NOTICE: Record<string, string> = {
  en: 'This article is published in French. The original French version is displayed below.',
  ar: '\u0647\u0630\u0627 \u0627\u0644\u0645\u0642\u0627\u0644 \u0645\u0646\u0634\u0648\u0631 \u0628\u0627\u0644\u0644\u063a\u0629 \u0627\u0644\u0641\u0631\u0646\u0633\u064a\u0629. \u064a\u0638\u0647\u0631 \u0627\u0644\u0646\u0635 \u0627\u0644\u0641\u0631\u0646\u0633\u064a \u0627\u0644\u0623\u0635\u0644\u064a \u0623\u062f\u0646\u0627\u0647.',
};

function upsertMeta(attribute: 'name' | 'property', key: string, content: string): () => void {
  const selector = `meta[${attribute}="${key}"]`;
  const existing = document.head.querySelector<HTMLMetaElement>(selector);
  if (existing) {
    const previous = existing.getAttribute('content');
    existing.setAttribute('content', content);
    return () => {
      if (previous === null) existing.removeAttribute('content');
      else existing.setAttribute('content', previous);
    };
  }
  const meta = document.createElement('meta');
  meta.setAttribute(attribute, key);
  meta.setAttribute('content', content);
  document.head.appendChild(meta);
  return () => meta.remove();
}

function upsertCanonical(href: string): () => void {
  const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (existing) {
    const previous = existing.getAttribute('href');
    existing.setAttribute('href', href);
    return () => {
      if (previous === null) existing.removeAttribute('href');
      else existing.setAttribute('href', previous);
    };
  }
  const link = document.createElement('link');
  link.rel = 'canonical';
  link.href = href;
  document.head.appendChild(link);
  return () => link.remove();
}

export default function BlogArticle({ slug, onPageChange }: BlogArticleProps) {
  const [copied, setCopied] = useState(false);
  const { t, dir, lang } = useTranslation();

  const post = staticBlogArticles[slug];

  useEffect(() => {
    if (!post) {
      document.title = t('blogArticle.notFound');
      return;
    }

    const title = post.seoTitle || post.title;
    const description = post.metaDescription || post.excerpt;
    const canonical = blogCanonicalUrl(post.slug);
    const image = post.coverImageUrl ? new URL(post.coverImageUrl, window.location.origin).href : '';
    const ogTitle = post.ogTitle || post.title;
    const ogDescription = post.ogDescription || description;

    let restoreCanonical: () => void = () => {};
    const restores = [
      upsertMeta('name', 'description', description),
      upsertMeta('property', 'og:title', ogTitle),
      upsertMeta('property', 'og:description', ogDescription),
      upsertMeta('property', 'og:url', canonical),
      upsertMeta('property', 'og:type', 'article'),
      upsertMeta('name', 'twitter:card', 'summary_large_image'),
      upsertMeta('name', 'twitter:title', ogTitle),
      upsertMeta('name', 'twitter:description', ogDescription),
    ];
    if (image) {
      restores.push(upsertMeta('property', 'og:image', image));
      restores.push(upsertMeta('name', 'twitter:image', image));
    }
    restoreCanonical = upsertCanonical(canonical);

    // Run after the language provider's title effect so the article title wins.
    const titleTimer = window.setTimeout(() => {
      document.title = title;
    }, 0);

    return () => {
      window.clearTimeout(titleTimer);
      restores.forEach((restore) => restore());
      restoreCanonical();
    };
  }, [post, lang]);

  if (!post) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-32 text-center" dir={dir}>
        <h1 className="text-4xl font-serif italic text-stone-900 mb-6">{t('blogArticle.notFound')}</h1>
        <p className="text-stone-500 font-sans font-light mb-10">{t('blog.noArticlesDesc')}</p>
        <button type="button" onClick={() => onPageChange('blog')} className="cursor-pointer inline-flex items-center gap-2 bg-stone-900 text-white text-[10px] uppercase tracking-[0.2em] px-8 py-4 font-semibold hover:bg-champagne-500 transition-colors">
          {dir === 'rtl' ? <ArrowRight size={14} /> : <ArrowLeft size={14} />}
          {t('blogArticle.back')}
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

  const fallbackNotice = FALLBACK_NOTICE[lang] || '';
  const publishedDate = post.publishedAt
    ? new Date(post.publishedAt).toLocaleDateString(lang, { year: 'numeric', month: 'long', day: 'numeric' })
    : '';
  const readingTime = t('blogArticle.minRead', { min: post.readingMinutes ?? 5 });

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-24 md:pt-4 md:pb-32 animate-fade-in" dir={dir}>
      <a
        href="/blog"
        onClick={(event) => { event.preventDefault(); onPageChange('blog'); }}
        className="cursor-pointer inline-flex items-center gap-2 text-[10px] font-sans uppercase tracking-[0.2em] text-stone-500 hover:text-stone-900 transition-colors mb-12 group"
      >
        {dir === 'rtl' ? <ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /> : <ArrowLeft size={14} className="transition-transform group-hover:-translate-x-1" />}
        {t('blogArticle.back')}
      </a>

      {lang !== 'fr' && fallbackNotice && (
        <div role="note" className="mb-12 flex items-start gap-4 border border-champagne-200 bg-champagne-50 px-5 py-4" dir={dir}>
          <span className="mt-0.5 flex-none bg-stone-900 px-2 py-1 text-[9px] font-bold uppercase tracking-[0.2em] text-white">FR</span>
          <p className="font-sans text-sm font-light leading-relaxed text-stone-600">{fallbackNotice}</p>
        </div>
      )}

      <article lang="fr" dir="ltr">
        <div className="mb-10">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 mb-6">
            <span className="text-champagne-700 text-[10px] font-bold uppercase tracking-[0.3em] font-sans">{post.categoryLabel}</span>
            <span className="font-sans text-[10px] font-bold uppercase tracking-[0.2em] text-stone-500">FR</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-serif italic text-stone-900 leading-[1.15] tracking-tight mb-8">{post.title}</h1>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[10px] font-sans tracking-widest text-stone-500 uppercase pb-10 border-b border-champagne-100">
            <span className="flex items-center gap-2 text-stone-700 font-semibold"><Clock size={13} />{readingTime}</span>
            {publishedDate && (
              <span className="flex items-center gap-2"><Calendar size={13} />{publishedDate}</span>
            )}
          </div>
        </div>

        <figure className="mb-14 md:mb-16">
          <img src={post.coverImageUrl} alt={post.coverImageAlt || post.title} className="w-full h-auto bg-stone-100" />
          {post.coverImageCaption && (
            <figcaption className="mt-3 font-sans text-xs font-light italic text-stone-500">{post.coverImageCaption}</figcaption>
          )}
        </figure>

        <div
          className="blog-article-content max-w-none font-sans text-stone-600 leading-[2] text-[15px] md:text-base font-light"
          dangerouslySetInnerHTML={{ __html: post.contentHtml }}
        />

        {post.tags.length > 0 && (
          <div className="mt-16 flex flex-wrap gap-2">
            {post.tags.map((tag) => (
              <span key={tag} className="text-[9px] font-sans uppercase tracking-widest text-stone-500 bg-stone-50 border border-stone-200 px-3 py-1.5">#{tag}</span>
            ))}
          </div>
        )}
      </article>

      <div className="mt-16 pt-10 border-t border-champagne-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <p className="font-sans text-[10px] uppercase tracking-[0.2em] text-stone-500">CCJAOUHARA</p>
        <button type="button" onClick={handleCopyLink} className="cursor-pointer flex items-center gap-2 text-[10px] font-sans uppercase tracking-widest text-stone-500 hover:text-stone-900 transition-colors border border-stone-200 px-4 py-2.5">
          {copied ? <><Check size={14} className="text-green-600" />{t('blogArticle.linkCopied')}</> : <><Link size={14} />{t('blogArticle.copyLink')}</>}
        </button>
      </div>
    </div>
  );
}
