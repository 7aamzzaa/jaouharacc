import { useState, useMemo } from 'react';
import { useTranslation } from '../i18n';
import { Search, Clock, ArrowRight, Calendar, ChevronDown, RotateCcw } from 'lucide-react';
import { staticBlogArticleList } from '../data/staticBlogArticles';

interface BlogProps {
  onPageChange: (pageName: string, params?: any) => void;
}

const POSTS_PER_PAGE = 6;

export default function Blog({ onPageChange }: BlogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [visibleCount, setVisibleCount] = useState(POSTS_PER_PAGE);
  const { t, dir, lang } = useTranslation();

  const allPosts = staticBlogArticleList;
  const featured = allPosts[0] ?? null;

  const categories = useMemo(() => {
    const seen = new Set<string>();
    return allPosts
      .filter((post) => {
        if (seen.has(post.categoryKey)) return false;
        seen.add(post.categoryKey);
        return true;
      })
      .map((post) => ({ key: post.categoryKey, label: post.categoryLabel }));
  }, [allPosts]);

  const isFiltering = selectedCategory !== 'all' || searchQuery.trim().length > 0;

  const filteredPosts = useMemo(() => {
    let list = allPosts;
    if (selectedCategory !== 'all') {
      list = list.filter((post) => post.categoryKey === selectedCategory);
    }
    const query = searchQuery.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (post) =>
          post.title.toLowerCase().includes(query) ||
          post.excerpt.toLowerCase().includes(query) ||
          post.categoryLabel.toLowerCase().includes(query) ||
          post.tags.some((tag) => tag.toLowerCase().includes(query)),
      );
    }
    return list;
  }, [allPosts, selectedCategory, searchQuery]);

  // The featured story is only displayed separately when nothing is filtered.
  // When a filter is active every matching article (including the featured one)
  // appears in the grid.
  const showFeatured = !isFiltering && Boolean(featured);
  const gridPosts = showFeatured ? allPosts.slice(1) : filteredPosts;
  const visiblePosts = gridPosts.slice(0, visibleCount);
  const hasMore = gridPosts.length > visibleCount;

  const openArticle = (slug: string) => onPageChange('blog-article', { slug });
  const resetFilters = () => {
    setSelectedCategory('all');
    setSearchQuery('');
    setVisibleCount(POSTS_PER_PAGE);
  };

  const readingTime = (minutes?: number) => t('blogArticle.minRead', { min: minutes ?? 5 });
  const formatDate = (value: string) => {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(lang);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-24 md:pt-4 md:pb-32 animate-fade-in" dir={dir}>
      <div className="text-center mb-20 md:mb-28 animate-fade-in-up">
        <span className="text-champagne-700 text-[10px] font-bold uppercase tracking-[0.4em] font-sans mb-5 block">{t('blog.header.label')}</span>
        <h1 className="text-5xl md:text-7xl lg:text-8xl font-serif italic text-stone-900 tracking-tight leading-[1.05] mb-10">{t('blog.header.title')}</h1>
        <p className="text-stone-500 font-sans text-sm md:text-base max-w-2xl mx-auto leading-loose font-light italic">{t('blog.header.desc')}</p>
      </div>

      {allPosts.length === 0 && (
        <div className="text-center py-32">
          <h3 className="text-2xl font-serif text-stone-900 italic mb-4">{t('blog.noArticles')}</h3>
          <p className="text-sm text-stone-500 font-sans font-light mb-8">{t('blog.noArticlesDesc')}</p>
        </div>
      )}

      {allPosts.length > 0 && (
        <>
          {showFeatured && featured && (
            <a
              href={`/blog/${featured.slug}`}
              onClick={(event) => { event.preventDefault(); openArticle(featured.slug); }}
              className="group block cursor-pointer grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center mb-24 md:mb-32 border-b border-champagne-100 pb-24 md:pb-32"
            >
              <div className="aspect-[4/3] overflow-hidden bg-stone-100">
                <img src={featured.coverImageUrl} alt={featured.coverImageAlt || featured.title} className="w-full h-full object-cover transition-all duration-1000 ease-in-out group-hover:scale-105" />
              </div>
              <div className="lg:py-8">
                <div className="flex items-center gap-4 mb-6">
                  <span className="bg-stone-900 text-white text-[9px] font-bold uppercase tracking-[0.2em] px-3 py-1.5">{t('blog.featured')}</span>
                  <span className="text-champagne-700 text-[10px] font-bold uppercase tracking-[0.2em]">{featured.categoryLabel}</span>
                </div>
                <h2 className="text-3xl md:text-4xl lg:text-5xl font-serif italic text-stone-900 leading-tight mb-6 group-hover:text-champagne-700 transition-colors">{featured.title}</h2>
                <p className="text-stone-500 font-sans text-sm md:text-base leading-loose font-light mb-8 max-w-lg">{featured.excerpt}</p>
                <div className="flex flex-wrap items-center gap-6 text-[10px] font-sans tracking-widest text-stone-500 uppercase mb-8">
                  {formatDate(featured.publishedAt) && (
                    <span className="flex items-center gap-1"><Calendar size={12} />{formatDate(featured.publishedAt)}</span>
                  )}
                  <span className="flex items-center gap-1"><Clock size={12} />{readingTime(featured.readingMinutes)}</span>
                </div>
                <span className="inline-flex items-center gap-3 text-stone-900 text-[10px] font-sans tracking-[0.2em] uppercase font-bold border-b border-stone-900 pb-1 group-hover:text-champagne-700 group-hover:border-champagne-700 transition-colors">{t('blog.readArticle')}<ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /></span>
              </div>
            </a>
          )}

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 mb-12">
            <div className="relative w-full sm:w-80">
              <Search size={16} className={`absolute top-1/2 -translate-y-1/2 text-stone-500 ${dir === 'rtl' ? 'right-3' : 'left-3'}`} />
              <input
                type="text"
                placeholder={t('blog.searchPlaceholder')}
                value={searchQuery}
                onChange={(event) => { setSearchQuery(event.target.value); setVisibleCount(POSTS_PER_PAGE); }}
                className={`w-full bg-stone-50 border border-stone-200 text-sm font-sans py-3 focus:border-champagne-400 focus:outline-none transition-colors ${dir === 'rtl' ? 'pr-10 pl-4' : 'pl-10 pr-4'}`}
              />
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => { setSelectedCategory('all'); setVisibleCount(POSTS_PER_PAGE); }}
                className={`cursor-pointer px-4 py-2 text-[10px] font-sans uppercase tracking-widest border transition-colors ${selectedCategory === 'all' ? 'bg-stone-900 text-white border-stone-900' : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-400'}`}
              >
                {t('blog.all')}
              </button>
              {categories.map((category) => (
                <button
                  key={category.key}
                  type="button"
                  onClick={() => { setSelectedCategory(category.key); setVisibleCount(POSTS_PER_PAGE); }}
                  className={`cursor-pointer px-4 py-2 text-[10px] font-sans uppercase tracking-widest border transition-colors ${selectedCategory === category.key ? 'bg-stone-900 text-white border-stone-900' : 'bg-transparent text-stone-500 border-stone-200 hover:border-stone-400'}`}
                >
                  {category.label}
                </button>
              ))}
            </div>
          </div>

          {gridPosts.length === 0 ? (
            <div className="text-center py-24">
              <h3 className="text-2xl font-serif text-stone-900 italic mb-4">{t('blog.empty.title')}</h3>
              <p className="text-sm text-stone-500 font-sans font-light mb-8">{t('blog.empty.desc')}</p>
              <button type="button" onClick={resetFilters} className="cursor-pointer inline-flex items-center gap-2 border border-stone-900 text-stone-900 text-[10px] uppercase tracking-[0.2em] px-8 py-4 font-semibold hover:bg-stone-900 hover:text-white transition-colors">
                <RotateCcw size={14} />{t('blog.empty.reset')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8 md:gap-12">
              {visiblePosts.map((post) => (
                <a
                  key={post.id}
                  href={`/blog/${post.slug}`}
                  onClick={(event) => { event.preventDefault(); openArticle(post.slug); }}
                  className="group cursor-pointer flex flex-col"
                >
                  <div className="aspect-[4/3] overflow-hidden bg-stone-100 mb-6">
                    <img src={post.coverImageUrl} alt={post.coverImageAlt || post.title} className="w-full h-full object-cover transition-all duration-700 group-hover:scale-105" loading="lazy" decoding="async" />
                  </div>
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-champagne-700 text-[9px] font-bold uppercase tracking-[0.2em]">{post.categoryLabel}</span>
                  </div>
                  <h3 className="text-xl md:text-2xl font-serif italic text-stone-900 leading-tight mb-3 group-hover:text-champagne-700 transition-colors">{post.title}</h3>
                  <p className="text-stone-500 font-sans text-sm leading-relaxed font-light mb-4 line-clamp-3">{post.excerpt}</p>
                  <div className="mt-auto flex items-center gap-4 text-[9px] font-sans tracking-widest text-stone-500 uppercase">
                    {formatDate(post.publishedAt) && (
                      <span className="flex items-center gap-1"><Calendar size={11} />{formatDate(post.publishedAt)}</span>
                    )}
                    <span className="flex items-center gap-1"><Clock size={11} />{readingTime(post.readingMinutes)}</span>
                  </div>
                </a>
              ))}
            </div>
          )}

          {hasMore && (
            <div className="text-center mt-20">
              <button type="button" onClick={() => setVisibleCount((value) => value + POSTS_PER_PAGE)} className="cursor-pointer inline-flex items-center gap-3 border border-stone-900 text-stone-900 text-[10px] uppercase tracking-[0.2em] px-10 py-4 font-semibold hover:bg-stone-900 hover:text-white transition-all duration-300">{t('blog.loadMore')}<ChevronDown size={16} /></button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
