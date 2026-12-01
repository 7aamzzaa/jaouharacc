import { useState, useEffect, useMemo } from 'react';
import { useTranslation } from '../i18n';
import { Search, Clock, ArrowLeft, ArrowRight, Calendar, RefreshCw, ChevronDown } from 'lucide-react';
import type { PublicBlogPost } from '../types';

interface BlogProps {
  onPageChange: (pageName: string, params?: any) => void;
}

const POSTS_PER_PAGE = 6;

export default function Blog({ onPageChange }: BlogProps) {
  const [posts, setPosts] = useState<PublicBlogPost[]>([]);
  const [categories, setCategories] = useState<{ key: string; label: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [visibleCount, setVisibleCount] = useState(POSTS_PER_PAGE);
  const { t, dir, lang } = useTranslation();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/blog/posts?lang=${encodeURIComponent(lang)}`);
        if (!res.ok) throw new Error('Failed to load blog posts');
        const data = await res.json();
        if (!cancelled) {
          setPosts(Array.isArray(data.posts) ? data.posts : []);
          setCategories(Array.isArray(data.categories) ? data.categories : []);
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Failed to load blog posts');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [lang]);

  const featured = posts[0] || null;

  const filteredPosts = useMemo(() => {
    let list = posts.slice(featured ? 1 : 0);
    if (selectedCategory !== 'all') {
      list = list.filter((p) => p.categoryKey === selectedCategory);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (p) => p.title.toLowerCase().includes(q) || p.excerpt.toLowerCase().includes(q) || p.tags.some((tag) => tag.toLowerCase().includes(q)),
      );
    }
    return list;
  }, [posts, featured, selectedCategory, searchQuery]);

  const visiblePosts = filteredPosts.slice(0, visibleCount);
  const hasMore = visibleCount < filteredPosts.length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-24 md:pt-4 md:pb-32 animate-fade-in" dir={dir}>
      <div className="text-center mb-20 md:mb-28 animate-fade-in-up">
        <span className="text-champagne-600 text-[10px] font-bold uppercase tracking-[0.4em] font-sans mb-5 block">{t('blog.header.label')}</span>
        <h1 className="text-5xl md:text-7xl lg:text-8xl font-serif italic text-stone-900 tracking-tight leading-[1.05] mb-10">{t('blog.header.title')}</h1>
        <p className="text-stone-500 font-sans text-sm md:text-base max-w-2xl mx-auto leading-loose font-light italic">{t('blog.header.desc')}</p>
      </div>

      {loading && <div className="text-center py-20 text-stone-400">{t('blog.loading') || 'Loading...'}</div>}
      {error && <div className="text-center py-20 text-rose-500">{error}</div>}

      {!loading && !error && posts.length === 0 && (
        <div className="text-center py-32">
          <h3 className="text-2xl font-serif text-stone-900 italic mb-4">{t('blog.noArticles') || 'No articles yet'}</h3>
          <p className="text-sm text-stone-500 font-sans font-light mb-8">{t('blog.noArticlesDesc') || 'New stories will appear here soon.'}</p>
        </div>
      )}

      {!loading && !error && posts.length > 0 && (
        <>
          {featured && selectedCategory === 'all' && !searchQuery && (
            <div onClick={() => onPageChange('blog-article', { slug: featured.slug })} className="group cursor-pointer grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center mb-24 md:mb-32 border-b border-champagne-100 pb-24 md:pb-32">
              <div className="aspect-4/3 overflow-hidden bg-stone-100">
                <img src={featured.coverImageUrl} alt={featured.coverImageAlt || featured.title} className="w-full h-full object-cover transition-all duration-1000 ease-in-out group-hover:scale-105" />
              </div>
              <div className="lg:py-8">
                <div className="flex items-center gap-4 mb-6">
                  <span className="bg-stone-900 text-white text-[9px] font-bold uppercase tracking-[0.2em] px-3 py-1.5">{t('blog.featured') || 'Featured'}</span>
                  <span className="text-champagne-600 text-[10px] font-bold uppercase tracking-[0.2em]">{featured.categoryLabel}</span>
                </div>
                <h2 className="text-3xl md:text-4xl lg:text-5xl font-serif italic text-stone-900 leading-tight mb-6 group-hover:text-champagne-600 transition-colors">{featured.title}</h2>
                <p className="text-stone-500 font-sans text-sm md:text-base leading-loose font-light mb-8 max-w-lg">{featured.excerpt}</p>
                <div className="flex items-center gap-6 text-[10px] font-sans tracking-widest text-stone-400 uppercase mb-8">
                  <span className="flex items-center gap-2"><Calendar size={12} />{new Date(featured.publishedAt).toLocaleDateString(lang)}</span>
                  <span className="flex items-center gap-2"><Clock size={12} />5 min</span>
                </div>
                <span className="inline-flex items-center gap-3 text-stone-900 text-[10px] font-sans tracking-[0.2em] uppercase font-bold border-b border-stone-900 pb-1 group-hover:text-champagne-600 group-hover:border-champagne-600 transition-colors">{t('blog.readArticle')}<ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /></span>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 mb-12">
            <div className="relative w-full sm:w-80">
              <Search size={16} className={`absolute top-1/2 -translate-y-1/2 text-stone-400 ${dir === 'rtl' ? 'right-3' : 'left-3'}`} />
              <input type="text" placeholder={t('blog.searchPlaceholder')} value={searchQuery} onChange={(e) => { setSearchQuery(e.target.value); setVisibleCount(POSTS_PER_PAGE); }} className={`w-full bg-stone-50 border border-stone-200 text-sm font-sans py-3 focus:border-champagne-400 focus:outline-none transition-colors ${dir === 'rtl' ? 'pr-10 pl-4' : 'pl-10 pr-4'}`} />
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <button onClick={() => { setSelectedCategory('all'); setVisibleCount(POSTS_PER_PAGE); }} className={`cursor-pointer px-4 py-2 text-[10px] font-sans uppercase tracking-widest border transition-colors ${selectedCategory === 'all' ? 'bg-stone-900 text-white border-stone-900' : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-400'}`}>{t('blog.all')}</button>
              {categories.map((cat) => (
                <button key={cat.key} onClick={() => { setSelectedCategory(cat.key); setVisibleCount(POSTS_PER_PAGE); }} className={`cursor-pointer px-4 py-2 text-[10px] font-sans uppercase tracking-widest border transition-colors ${selectedCategory === cat.key ? 'bg-stone-900 text-white border-stone-900' : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-400'}`}>{cat.label}</button>
              ))}
            </div>
          </div>

          {filteredPosts.length === 0 ? (
            <div className="text-center py-20">
              <h3 className="text-2xl font-serif text-stone-900 italic mb-4">{t('blog.empty.title')}</h3>
              <p className="text-sm text-stone-500 font-sans font-light mb-8">{t('blog.empty.desc')}</p>
              <button onClick={() => { setSearchQuery(''); setSelectedCategory('all'); setVisibleCount(POSTS_PER_PAGE); }} className="cursor-pointer inline-flex items-center gap-2 bg-stone-900 text-white text-[10px] uppercase tracking-[0.2em] px-8 py-4 font-semibold hover:bg-champagne-500 transition-colors"><RefreshCw size={14} />{t('blog.empty.reset')}</button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 md:gap-12">
              {visiblePosts.map((post) => (
                <div key={post.id} onClick={() => onPageChange('blog-article', { slug: post.slug })} className="group cursor-pointer flex flex-col">
                  <div className="aspect-4/3 overflow-hidden bg-stone-100 mb-6">
                    <img src={post.coverImageUrl} alt={post.coverImageAlt || post.title} className="w-full h-full object-cover transition-all duration-700 group-hover:scale-105" loading="lazy" />
                  </div>
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-champagne-600 text-[9px] font-bold uppercase tracking-[0.2em]">{post.categoryLabel}</span>
                  </div>
                  <h3 className="text-xl md:text-2xl font-serif italic text-stone-900 leading-tight mb-3 group-hover:text-champagne-600 transition-colors">{post.title}</h3>
                  <p className="text-stone-500 font-sans text-sm leading-relaxed font-light mb-4 line-clamp-3">{post.excerpt}</p>
                  <div className="mt-auto flex items-center gap-4 text-[9px] font-sans tracking-widest text-stone-400 uppercase">
                    <span className="flex items-center gap-1.5"><Calendar size={11} />{new Date(post.publishedAt).toLocaleDateString(lang)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasMore && (
            <div className="text-center mt-20">
              <button onClick={() => setVisibleCount((v) => v + POSTS_PER_PAGE)} className="cursor-pointer inline-flex items-center gap-3 border border-stone-900 text-stone-900 text-[10px] uppercase tracking-[0.2em] px-10 py-4 font-semibold hover:bg-stone-900 hover:text-white transition-all duration-300">{t('blog.loadMore')}<ChevronDown size={16} /></button>
            </div>
          )}
        </>
      )}
    </div>
  );
}