import { useEffect } from 'react';

export default function usePageMetadata(title, description, keywords) {
  useEffect(() => {
    document.title = title + ' | PostCinenma';
    document.querySelector('meta[name="description"]')?.setAttribute('content', description);
    document.querySelector('meta[name="keywords"]')?.setAttribute('content', keywords);
  }, [title, description, keywords]);
}
