import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';

export function createTempEntityId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-temp-${crypto.randomUUID()}`;
  }
  return `${prefix}-temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function updateArrayItem<T>(
  items: readonly T[],
  index: number,
  updater: (item: NoInfer<T>) => NoInfer<T>
): T[] {
  return items.map((item, i) => (i === index ? updater(item) : item));
}

export function removeArrayItem<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, i) => i !== index);
}

export function moveArrayItem<T>(items: readonly T[], index: number, direction: -1 | 1): T[] {
  const nextIndex = index + direction;
  if (nextIndex < 0 || nextIndex >= items.length) return [...items];
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy;
}

interface CommaListInputProps {
  label: string;
  values: readonly string[];
  onChange: (nextValues: string[]) => void;
  placeholder?: string;
  id?: string;
}

export const CommaListInput: React.FC<CommaListInputProps> = ({
  label,
  values,
  onChange,
  placeholder,
  id,
}) => {
  const joinedExternal = values.join(', ');
  const [localText, setLocalText] = React.useState(joinedExternal);
  const [isFocused, setIsFocused] = React.useState(false);

  React.useEffect(() => {
    if (!isFocused) {
      setLocalText(joinedExternal);
    }
  }, [joinedExternal, isFocused]);

  return (
    <div>
      <label
        htmlFor={id}
        className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={isFocused ? localText : joinedExternal}
        onFocus={() => {
          setLocalText(joinedExternal);
          setIsFocused(true);
        }}
        onBlur={() => {
          setIsFocused(false);
          const normalized = localText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          onChange(normalized);
        }}
        onChange={(e) => {
          const val = e.target.value;
          setLocalText(val);
          onChange(
            val
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          );
        }}
        placeholder={placeholder}
        className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] font-mono focus:outline-none focus:ring-1 focus:ring-[#121212]"
      />
    </div>
  );
};

interface EntityCardHeaderProps {
  idBadge: string;
  title: string;
  index: number;
  total: number;
  entityNoun: string;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

export const EntityCardHeader: React.FC<EntityCardHeaderProps> = ({
  idBadge,
  title,
  index,
  total,
  entityNoun,
  onMoveUp,
  onMoveDown,
  onDelete,
}) => (
  <div className="flex items-center justify-between gap-2 border-b border-[#121212]/30 pb-3">
    <div className="flex items-center gap-2 min-w-0">
      <span
        className="font-mono text-[9px] px-2 py-0.5 bg-[#121212] text-[#F4F1EA] font-semibold tracking-wider shrink-0"
        title={idBadge}
      >
        {idBadge.length > 14 ? idBadge.slice(0, 8) : idBadge}
      </span>
      <span className="font-serif-display text-lg font-bold italic text-[#121212] truncate">
        {title || `Untitled ${entityNoun}`}
      </span>
    </div>

    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={onMoveUp}
        disabled={index === 0}
        className="p-1 text-[#121212]/70 hover:text-[#121212] hover:bg-[#EAE6DC] disabled:opacity-30 cursor-pointer"
        title={`Move ${entityNoun} up`}
        aria-label={`Move ${title || entityNoun} up`}
      >
        <ArrowUp className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onMoveDown}
        disabled={index === total - 1}
        className="p-1 text-[#121212]/70 hover:text-[#121212] hover:bg-[#EAE6DC] disabled:opacity-30 cursor-pointer"
        title={`Move ${entityNoun} down`}
        aria-label={`Move ${title || entityNoun} down`}
      >
        <ArrowDown className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={onDelete}
        className="p-1 text-[#121212]/60 hover:text-red-700 hover:bg-[#EAE6DC] transition-colors cursor-pointer"
        title={`Delete ${entityNoun}`}
        aria-label={`Delete ${title || entityNoun}`}
      >
        <Trash2 className="w-4 h-4" />
      </button>
    </div>
  </div>
);

interface BulletListEditorProps {
  label: string;
  addLabel: string;
  bullets: readonly string[];
  onChange: (nextBullets: string[]) => void;
  placeholder?: string;
}

export const BulletListEditor: React.FC<BulletListEditorProps> = ({
  label,
  addLabel,
  bullets,
  onChange,
  placeholder = 'Describe concrete accomplishment and impact...',
}) => (
  <div className="space-y-2 pt-2 border-t border-[#121212]/20">
    <div className="flex justify-between items-center">
      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]">
        {label}
      </label>
      <button
        type="button"
        onClick={() => onChange([...bullets, ''])}
        className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] hover:underline flex items-center gap-1 cursor-pointer"
      >
        <Plus className="w-3 h-3" /> {addLabel}
      </button>
    </div>

    {bullets.map((bullet, bIdx) => (
      <div key={bIdx} className="flex items-start gap-1.5">
        <span className="text-[#121212] font-serif-display font-bold text-sm mt-1">§</span>
        <textarea
          rows={2}
          value={bullet}
          placeholder={placeholder}
          onChange={(e) => onChange(updateArrayItem(bullets, bIdx, () => e.target.value))}
          className="flex-1 bg-[#FAF8F5] border border-[#121212]/40 p-2 text-xs text-[#121212] font-sans focus:outline-none focus:border-[#121212] leading-relaxed"
        />
        <div className="flex flex-col gap-0.5 mt-0.5">
          <button
            type="button"
            disabled={bIdx === 0}
            onClick={() => onChange(moveArrayItem(bullets, bIdx, -1))}
            className="p-0.5 text-[#121212]/50 hover:text-[#121212] disabled:opacity-25 cursor-pointer"
            title="Move bullet up"
            aria-label={`Move bullet ${bIdx + 1} up`}
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={bIdx === bullets.length - 1}
            onClick={() => onChange(moveArrayItem(bullets, bIdx, 1))}
            className="p-0.5 text-[#121212]/50 hover:text-[#121212] disabled:opacity-25 cursor-pointer"
            title="Move bullet down"
            aria-label={`Move bullet ${bIdx + 1} down`}
          >
            <ArrowDown className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onChange(removeArrayItem(bullets, bIdx))}
            className="p-0.5 text-[#121212]/50 hover:text-red-700 cursor-pointer"
            title="Remove bullet"
            aria-label={`Remove bullet ${bIdx + 1}`}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    ))}
  </div>
);
