import { useEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { useTranslation } from '../../../i18n';
import { showToast } from '../../ToastContainer';
import type { BlogAdminPost, BlogAdminListResponse, BlogLocale, BlogTranslation } from '../../../types';
import {
  Plus,
  RefreshCw,
  X,
  Save,
  Eye,
  Upload,
  Trash2,
  Check,
  AlertTriangle,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link,
  Undo,
  Redo,
  Heading2,
  Heading3,
  Quote,
} from 'lucide-react';

interface Props {
  onSessionExpired: () => void;
}

type Locale = BlogLocale;

const LOCALES: Locale[] = ['en', 'fr', 'ar'];

function emptyTranslation(locale: Locale): BlogTranslation {
  return {
    locale,
    title: '',
    excerpt: '',
    contentHtml: '',
    categoryLabel: '',
    tags: [],
    seoTitle: '',
    metaDescription: '',
    coverAlt: '',
  };
}

function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 160);
}

export default function AdminBlogPanel({ onSessionExpired }: Props) {
  const { t } = useTranslation();
  const [data, setData] = useState<BlogAdminListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showEditor, setShowEditor] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogAdminPost | null>(null);
  const [localeTab, setLocaleTab] = useState<Locale>('en');
  const [saving, setSaving] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  // Form state
  const [slug, setSlug] = useState('');
  const [categoryKey, setCategoryKey] = useState('journal');
  const [author, setAuthor] = useState('ccjaouhara Atelier');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [coverImagePath, setCoverImagePath] = useState('');
  const [translations, setTranslations] = useState<Record<Locale, BlogTranslation>>({
    en: emptyTranslation('en'),
    fr: emptyTranslation('fr'),
    ar: emptyTranslation('ar'),
  });
  const [tagsInput, setTagsInput] = useState('');
  const editorRef = useRef<HTMLDivElement>(null);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/blog/posts', { credentials: 'include' });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) throw new Error('Failed to load');
      const json = await res.json();
      setData(json);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load blog posts', true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!showEditor) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [showEditor]);

  const posts = (data?.posts || []).filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const title = p.translations?.en?.title || '';
      if (!title.toLowerCase().includes(q) && !p.slug.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  function resetForm() {
    setEditingPost(null);
    setSlug('');
    setCategoryKey('journal');
    setAuthor('ccjaouhara Atelier');
    setCoverImageUrl('');
    setCoverImagePath('');
    setTranslations({ en: emptyTranslation('en'), fr: emptyTranslation('fr'), ar: emptyTranslation('ar') });
    setTagsInput('');
    setLocaleTab('en');
    setSlugManuallyEdited(false);
    if (editorRef.current) editorRef.current.innerHTML = '';
  }

  function openCreate() {
    resetForm();
    setShowEditor(true);
  }

  function openEdit(post: BlogAdminPost) {
    setEditingPost(post);
    setSlug(post.slug);
    setCategoryKey(post.categoryKey || 'journal');
    setAuthor(post.author || 'ccjaouhara Atelier');
    setCoverImageUrl(post.coverImageUrl || '');
    setCoverImagePath(post.coverImagePath || '');
    const nextTranslations = {
      en: { ...emptyTranslation('en'), ...post.translations?.en, tags: post.translations?.en?.tags || [] },
      fr: { ...emptyTranslation('fr'), ...post.translations?.fr, tags: post.translations?.fr?.tags || [] },
      ar: { ...emptyTranslation('ar'), ...post.translations?.ar, tags: post.translations?.ar?.tags || [] },
    };
    setTranslations(nextTranslations);
    setLocaleTab('en');
    setTagsInput((nextTranslations.en.tags || []).join(', '));
    setSlugManuallyEdited(true);
    setShowEditor(true);
    setTimeout(() => {
      if (editorRef.current) editorRef.current.innerHTML = nextTranslations.en.contentHtml || '';
    }, 100);
  }

  useEffect(() => {
    // When switching locale tab, load contentHtml into editor and update tags
    if (showEditor && editorRef.current) {
      editorRef.current.innerHTML = translations[localeTab].contentHtml || '';
      setTagsInput((translations[localeTab].tags || []).join(', '));
    }
  }, [localeTab]);

  function updateTranslation<K extends keyof BlogTranslation>(field: K, value: BlogTranslation[K]) {
    setTranslations((prev) => ({
      ...prev,
      [localeTab]: { ...prev[localeTab], [field]: value },
    }));
  }

  function syncEditorContent() {
    if (editorRef.current) {
      const html = editorRef.current.innerHTML;
      setTranslations((prev) => ({
        ...prev,
        [localeTab]: { ...prev[localeTab], contentHtml: html },
      }));
    }
  }

  function execCommand(command: string, value?: string) {
    document.execCommand(command, false, value);
    if (editorRef.current) editorRef.current.focus();
    syncEditorContent();
  }

  function insertLink() {
    const url = prompt('Enter URL:');
    if (url) execCommand('createLink', url);
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      showToast('Cover image must be 3 MB or smaller', true);
      return;
    }
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = String(reader.result || '');
        const res = await fetch('/api/admin/blog/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ name: file.name, type: file.type, base64 }),
        });
        if (res.status === 401) {
          onSessionExpired();
          return;
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'Upload failed');
        setCoverImageUrl(json.url || '');
        setCoverImagePath(json.path || '');
        showToast('Cover image uploaded', false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      showToast(err?.message || 'Upload failed', true);
    }
  }

  async function saveDraft() {
    syncEditorContent();
    setSaving(true);
    try {
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 25);
      const payload = {
        slug: slug || undefined,
        categoryKey,
        coverImageUrl: coverImageUrl || undefined,
        coverImagePath: coverImagePath || undefined,
        author,
        expectedVersion: editingPost?.version,
        translations: Object.fromEntries(
          LOCALES.map((l) => [
            l,
            {
              ...translations[l],
              tags: l === localeTab ? tags : translations[l].tags,
            },
          ]),
        ),
      };
      const url = editingPost ? `/api/admin/blog/posts/${editingPost.id}` : '/api/admin/blog/posts';
      const method = editingPost ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || 'Save failed';
        if (res.status === 409) {
          showToast('Version conflict: this article was updated elsewhere. Your edits are kept. Reload and reopen to get the latest version.', true);
        } else {
          showToast(msg, true);
        }
        return;
      }
      showToast('Draft saved', false);
      if (editingPost) {
        const resList = await fetch('/api/admin/blog/posts', { credentials: 'include' });
        if (resList.ok) {
          const jsonList = await resList.json();
          setData(jsonList);
          const refreshed = (jsonList.posts || []).find((p: BlogAdminPost) => p.id === editingPost.id);
          if (refreshed) {
            setEditingPost(refreshed);
            showToast('Draft saved. You can continue editing (version updated).', false);
          } else {
            setShowEditor(false);
            resetForm();
            showToast('Draft saved. Please reopen the article if you need to continue editing.', false);
          }
        } else {
          await load();
          setShowEditor(false);
          resetForm();
        }
      } else {
        await load();
        setShowEditor(false);
        resetForm();
      }
    } catch (err: any) {
      showToast(err?.message || 'Save failed', true);
    } finally {
      setSaving(false);
    }
  }

  async function publishPost() {
    if (!editingPost) {
      showToast('Save the draft first, then publish.', true);
      return;
    }
    syncEditorContent();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/blog/posts/${editingPost.id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ expectedVersion: editingPost.version }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || 'Publish failed';
        if (res.status === 409) {
          showToast('Version conflict: reload the article before publishing. Your edits are kept in the editor.', true);
        } else {
          showToast(msg, true);
        }
        return;
      }
      showToast('Article published', false);
      setShowEditor(false);
      resetForm();
      await load();
    } catch (err: any) {
      showToast(err?.message || 'Publish failed', true);
    } finally {
      setSaving(false);
    }
  }

  async function unpublishPost() {
    if (!editingPost) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/blog/posts/${editingPost.id}/unpublish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ expectedVersion: editingPost.version }),
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json.error || 'Unpublish failed';
        if (res.status === 409) {
          showToast('Version conflict: reload the article before unpublishing. Your edits are kept in the editor.', true);
        } else {
          showToast(msg, true);
        }
        return;
      }
      showToast('Article unpublished', false);
      setShowEditor(false);
      resetForm();
      await load();
    } catch (err: any) {
      showToast(err?.message || 'Unpublish failed', true);
    } finally {
      setSaving(false);
    }
  }

  async function deletePost(post: BlogAdminPost) {
    if (!confirm(t('admin.blog.confirmDelete') || 'Delete this article permanently?')) return;
    try {
      const res = await fetch(`/api/admin/blog/posts/${post.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Delete failed');
      }
      showToast('Article deleted', false);
      await load();
    } catch (err: any) {
      showToast(err?.message || 'Delete failed', true);
    }
  }

  function handleSlugChange(value: string) {
    setSlugManuallyEdited(true);
    setSlug(slugify(value));
  }

  useEffect(() => {
    if (!editingPost && !slugManuallyEdited && localeTab === 'en') {
      const generated = slugify(translations.en.title);
      setSlug(generated);
    }
  }, [translations.en.title, editingPost, slugManuallyEdited, localeTab]);

  const isPublished = editingPost?.status === 'published';

  return (
    <section className="bg-white border border-champagne-105 rounded-lg overflow-hidden">
      <div className="p-4 border-b border-champagne-100 bg-champagne-50/30 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <input
            type="text"
            placeholder={t('admin.blog.searchPlaceholder') || 'Search...'}
            className="w-full max-w-xs bg-white text-xs px-3 py-2 rounded-sm border border-stone-200 focus:outline-hidden focus:border-champagne-400"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="bg-white text-xs px-3 py-2 rounded-sm border border-stone-200"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">{t('admin.blog.allStatuses') || 'All'}</option>
            <option value="draft">{t('admin.blog.draft') || 'Draft'}</option>
            <option value="published">{t('admin.blog.published') || 'Published'}</option>
          </select>
          <button onClick={load} className="cursor-pointer text-stone-500 hover:text-champagne-600 p-2 border border-stone-200 rounded-sm">
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-[10px] text-stone-500 uppercase tracking-wider font-sans">
            <span>{t('admin.blog.kpis.total') || 'Total'}: {data?.kpis.total ?? 0}</span>
            <span>·</span>
            <span>{t('admin.blog.kpis.published') || 'Published'}: {data?.kpis.published ?? 0}</span>
            <span>·</span>
            <span>{t('admin.blog.kpis.drafts') || 'Drafts'}: {data?.kpis.drafts ?? 0}</span>
          </div>
          <button
            onClick={openCreate}
            className="cursor-pointer flex items-center gap-2 bg-stone-900 text-white text-[10px] uppercase tracking-widest px-4 py-2 hover:bg-champagne-600 transition-colors"
          >
            <Plus size={14} />
            {t('admin.blog.newArticle') || 'New Article'}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-stone-400 text-sm">Loading...</div>
      ) : posts.length === 0 ? (
        <div className="p-8 text-center text-stone-400 text-sm">{t('admin.blog.empty') || 'No articles yet.'}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-start">
            <thead>
              <tr className="border-b border-champagne-100 text-[10px] uppercase tracking-widest text-stone-500 font-sans">
                <th className="text-start p-4">Title</th>
                <th className="text-start p-4">Slug</th>
                <th className="text-start p-4">Status</th>
                <th className="text-start p-4">Updated</th>
                <th className="text-start p-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {posts.map((post) => (
                <tr key={post.id} className="border-b border-stone-100 text-sm hover:bg-stone-50/50">
                  <td className="p-4">{post.translations?.en?.title || '(untitled)'}</td>
                  <td className="p-4 text-stone-500 font-mono text-xs">{post.slug}</td>
                  <td className="p-4">
                    <span className={`px-2 py-1 text-[10px] rounded-sm ${post.status === 'published' ? 'bg-green-100 text-green-700' : 'bg-stone-100 text-stone-600'}`}>
                      {post.status}
                    </span>
                  </td>
                  <td className="p-4 text-stone-500 text-xs">{new Date(post.updatedAt).toLocaleDateString()}</td>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      <button onClick={() => openEdit(post)} className="cursor-pointer text-[10px] uppercase tracking-widest text-stone-600 hover:text-champagne-600 border border-stone-200 px-3 py-1.5">
                        Edit
                      </button>
                      <button onClick={() => deletePost(post)} className="cursor-pointer text-[10px] uppercase tracking-widest text-rose-600 hover:text-rose-800 border border-rose-200 px-3 py-1.5">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Editor Modal */}
      {showEditor && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-lg shadow-xl">
            <div className="flex items-center justify-between p-4 border-b border-stone-100">
              <h2 className="text-lg font-serif text-stone-900">
                {editingPost ? (t('admin.blog.editArticle') || 'Edit Article') : (t('admin.blog.newArticle') || 'New Article')}
              </h2>
              <button onClick={() => { if (confirm('Close editor? Unsaved changes may be lost.')) { setShowEditor(false); resetForm(); } }} className="cursor-pointer p-2 hover:bg-stone-100 rounded-sm">
                <X size={20} />
              </button>
            </div>

            <div className="p-4 space-y-6">
              {/* Locale tabs */}
              <div className="flex gap-2 border-b border-stone-100 pb-2">
                {LOCALES.map((loc) => (
                  <button
                    key={loc}
                    onClick={() => { syncEditorContent(); setLocaleTab(loc); }}
                    className={`cursor-pointer px-4 py-2 text-xs uppercase tracking-widest ${localeTab === loc ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}
                  >
                    {loc.toUpperCase()}
                  </button>
                ))}
              </div>

              {/* Basic fields */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.slug') || 'Slug'}</label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => handleSlugChange(e.target.value)}
                    disabled={isPublished}
                    className="w-full border border-stone-200 px-3 py-2 text-sm disabled:bg-stone-100"
                    placeholder="article-slug"
                  />
                  {isPublished && <p className="text-[10px] text-stone-400 mt-1">Slug is locked after publishing.</p>}
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.category') || 'Category key'}</label>
                  <input
                    type="text"
                    value={categoryKey}
                    onChange={(e) => setCategoryKey(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    placeholder="journal"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.author') || 'Author'}</label>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.tags') || 'Tags (comma separated)'}</label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    placeholder="jewelry, tips, style"
                  />
                </div>
              </div>

              {/* Cover image */}
              <div>
                <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-2">{t('admin.blog.coverImage') || 'Cover image'}</label>
                <div className="flex items-center gap-4 flex-wrap">
                  {coverImageUrl && (
                    <img src={coverImageUrl} alt="Cover" className="w-32 h-24 object-cover border border-stone-200" />
                  )}
                  <label className="cursor-pointer flex items-center gap-2 bg-stone-100 hover:bg-stone-200 px-4 py-2 text-xs uppercase tracking-widest">
                    <Upload size={14} />
                    {t('admin.blog.uploadCover') || 'Upload cover'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverUpload} className="hidden" />
                  </label>
                </div>
                {coverImageUrl && (
                  <input
                    type="text"
                    value={coverImageUrl}
                    onChange={(e) => setCoverImageUrl(e.target.value)}
                    className="w-full mt-2 border border-stone-200 px-3 py-2 text-xs"
                    placeholder="https://..."
                  />
                )}
              </div>

              {/* Translation fields */}
              <div className="border-t border-stone-100 pt-4 space-y-4">
                <p className="text-[10px] uppercase tracking-widest text-stone-400">
                  Editing: {localeTab.toUpperCase()} {localeTab === 'ar' && '(RTL)'}
                </p>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Title</label>
                  <input
                    type="text"
                    value={translations[localeTab].title}
                    onChange={(e) => updateTranslation('title', e.target.value)}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.excerpt') || 'Excerpt'}</label>
                  <textarea
                    value={translations[localeTab].excerpt}
                    onChange={(e) => updateTranslation('excerpt', e.target.value)}
                    rows={2}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.content') || 'Content'}</label>
                  {/* Rich text toolbar */}
                  <div className="flex flex-wrap gap-1 p-2 bg-stone-50 border border-stone-200 border-b-0">
                    <button type="button" onClick={() => execCommand('bold')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Bold"><Bold size={14} /></button>
                    <button type="button" onClick={() => execCommand('italic')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Italic"><Italic size={14} /></button>
                    <button type="button" onClick={() => execCommand('underline')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Underline"><Underline size={14} /></button>
                    <span className="w-px bg-stone-300 mx-1" />
                    <button type="button" onClick={() => execCommand('formatBlock', 'h2')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Heading 2"><Heading2 size={14} /></button>
                    <button type="button" onClick={() => execCommand('formatBlock', 'h3')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Heading 3"><Heading3 size={14} /></button>
                    <button type="button" onClick={() => execCommand('formatBlock', 'p')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm text-[10px]">P</button>
                    <span className="w-px bg-stone-300 mx-1" />
                    <button type="button" onClick={() => execCommand('insertUnorderedList')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Bullet list"><List size={14} /></button>
                    <button type="button" onClick={() => execCommand('insertOrderedList')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Numbered list"><ListOrdered size={14} /></button>
                    <button type="button" onClick={() => execCommand('formatBlock', 'blockquote')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Blockquote"><Quote size={14} /></button>
                    <span className="w-px bg-stone-300 mx-1" />
                    <button type="button" onClick={insertLink} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Link"><Link size={14} /></button>
                    <span className="w-px bg-stone-300 mx-1" />
                    <button type="button" onClick={() => execCommand('undo')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Undo"><Undo size={14} /></button>
                    <button type="button" onClick={() => execCommand('redo')} className="cursor-pointer p-2 hover:bg-stone-200 rounded-sm" title="Redo"><Redo size={14} /></button>
                  </div>
                  <div
                    ref={editorRef}
                    contentEditable
                    onInput={syncEditorContent}
                    className="w-full min-h-[200px] border border-stone-200 p-4 text-sm focus:outline-none focus:border-champagne-400 prose max-w-none"
                    dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                    style={{ direction: localeTab === 'ar' ? 'rtl' : 'ltr' }}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.seoTitle') || 'SEO title'}</label>
                    <input
                      type="text"
                      value={translations[localeTab].seoTitle}
                      onChange={(e) => updateTranslation('seoTitle', e.target.value)}
                      className="w-full border border-stone-200 px-3 py-2 text-sm"
                      dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">{t('admin.blog.metaDescription') || 'Meta description'}</label>
                    <textarea
                      value={translations[localeTab].metaDescription}
                      onChange={(e) => updateTranslation('metaDescription', e.target.value)}
                      rows={2}
                      className="w-full border border-stone-200 px-3 py-2 text-sm"
                      dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Cover alt text</label>
                  <input
                    type="text"
                    value={translations[localeTab].coverAlt}
                    onChange={(e) => updateTranslation('coverAlt', e.target.value)}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-widest text-stone-500 mb-1">Category label ({localeTab.toUpperCase()})</label>
                  <input
                    type="text"
                    value={translations[localeTab].categoryLabel}
                    onChange={(e) => updateTranslation('categoryLabel', e.target.value)}
                    className="w-full border border-stone-200 px-3 py-2 text-sm"
                    dir={localeTab === 'ar' ? 'rtl' : 'ltr'}
                  />
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 border-t border-stone-100 bg-stone-50">
              <div className="flex items-center gap-2">
                {editingPost && (
                  <button
                    onClick={() => setShowPreview(true)}
                    className="cursor-pointer flex items-center gap-2 px-4 py-2 text-xs uppercase tracking-widest border border-stone-200 hover:bg-stone-100"
                  >
                    <Eye size={14} /> {t('admin.blog.preview') || 'Preview'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {editingPost && isPublished && (
                  <button
                    onClick={unpublishPost}
                    disabled={saving}
                    className="cursor-pointer px-4 py-2 text-xs uppercase tracking-widest border border-stone-200 hover:bg-stone-100 disabled:opacity-50"
                  >
                    {t('admin.blog.unpublish') || 'Unpublish'}
                  </button>
                )}
                {editingPost && !isPublished && (
                  <button
                    onClick={publishPost}
                    disabled={saving}
                    className="cursor-pointer px-4 py-2 text-xs uppercase tracking-widest bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
                  >
                    {t('admin.blog.publish') || 'Publish'}
                  </button>
                )}
                <button
                  onClick={saveDraft}
                  disabled={saving}
                  className="cursor-pointer flex items-center gap-2 px-4 py-2 text-xs uppercase tracking-widest bg-stone-900 text-white hover:bg-champagne-600 disabled:opacity-50"
                >
                  <Save size={14} /> {t('admin.blog.saveDraft') || 'Save draft'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {showPreview && editingPost && (
        <div className="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-lg shadow-xl">
            <div className="flex items-center justify-between p-4 border-b border-stone-100">
              <h2 className="text-lg font-serif">Preview: {translations.en.title || editingPost.slug}</h2>
              <button onClick={() => setShowPreview(false)} className="cursor-pointer p-2 hover:bg-stone-100 rounded-sm">
                <X size={20} />
              </button>
            </div>
            <div className="p-6">
              {coverImageUrl && <img src={coverImageUrl} alt={translations[localeTab].coverAlt || ''} className="w-full max-h-80 object-cover mb-6" />}
              <p className="text-[10px] uppercase tracking-widest text-champagne-600 mb-2">{translations[localeTab].categoryLabel || categoryKey}</p>
              <h1 className="text-3xl font-serif italic text-stone-900 mb-4" dir={localeTab === 'ar' ? 'rtl' : 'ltr'}>{translations[localeTab].title || 'Untitled'}</h1>
              <p className="text-stone-500 mb-6" dir={localeTab === 'ar' ? 'rtl' : 'ltr'}>{translations[localeTab].excerpt}</p>
              <div className="prose max-w-none" dir={localeTab === 'ar' ? 'rtl' : 'ltr'} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(translations[localeTab].contentHtml || '<p>No content</p>', { ALLOWED_TAGS: ['p','br','h1','h2','h3','h4','strong','b','em','i','u','s','ul','ol','li','blockquote','a','code','pre','hr','img','figure','figcaption'], ALLOWED_ATTR: ['href','title','target','rel','src','alt','width','height','loading'] }) }} />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}