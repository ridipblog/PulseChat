import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';

export default function Avatar({
  name,
  src = null,
  color = '#6366f1',
  isGroup = false,
  isOnline = false,
  size = 'md',
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const sizes = {
    sm: 'h-8 w-8 text-xs',
    md: 'h-10 w-10 text-sm',
    lg: 'h-12 w-12 text-base',
  };

  const dotSizes = {
    sm: 'h-2.5 w-2.5',
    md: 'h-3 w-3',
    lg: 'h-3.5 w-3.5',
  };

  const initials = (name || '?')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const showImage = !isGroup && Boolean(src) && !imgError;

  return (
    <div className="relative inline-flex shrink-0">
      <div
        className={`${sizes[size]} flex items-center justify-center overflow-hidden rounded-full font-semibold text-white shadow-sm ring-1 ring-white/10`}
        style={{ backgroundColor: isGroup ? '#542e4d' : color }}
      >
        {isGroup ? (
          <Users className="h-4 w-4" />
        ) : showImage ? (
          <img
            src={src}
            alt={name || 'User avatar'}
            onError={() => setImgError(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          initials
        )}
      </div>
      {!isGroup && isOnline && (
        <span
          className={`${dotSizes[size]} absolute -bottom-0.5 -right-0.5 rounded-full bg-emerald-400 ring-2 ring-slate-900`}
          title="Online"
        />
      )}
    </div>
  );
}
