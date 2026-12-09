import React from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ApiCustomEntryItem, ApiCustomSection } from '../../types/api';
import {
  BulletListEditor,
  CommaListInput,
  EntityCardHeader,
  createTempEntityId,
  moveArrayItem,
  removeArrayItem,
  updateArrayItem,
} from './EditorPrimitives';

interface CustomSectionsEditorProps {
  section: ApiCustomSection;
  onUpdateSection: (updated: ApiCustomSection) => void;
  onDeleteSection: () => void;
}

export const CustomSectionsEditor: React.FC<CustomSectionsEditorProps> = ({
  section,
  onUpdateSection,
  onDeleteSection,
}) => {
  const addEntry = () => {
    const newEntry: ApiCustomEntryItem = {
      id: createTempEntityId('entry'),
      title: '',
      subtitle: '',
      description: '',
      date: '',
      startDate: '',
      endDate: '',
      isCurrent: false,
      location: '',
      highlights: [],
      technologies: [],
      links: [],
    };
    onUpdateSection({
      ...section,
      entries: [...section.entries, newEntry],
    });
  };

  const updateEntry = (idx: number, updater: (e: ApiCustomEntryItem) => ApiCustomEntryItem) => {
    onUpdateSection({
      ...section,
      entries: updateArrayItem(section.entries, idx, updater),
    });
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="border-b border-[#121212] pb-3 flex flex-wrap justify-between items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <span className="font-sans text-[9px] font-bold uppercase tracking-[0.25em] text-[#121212]/60 block mb-1">
            CUSTOM SECTION ({section.id.length > 14 ? section.id.slice(0, 8) : section.id})
          </span>
          <label
            htmlFor={`custom-section-title-${section.id}`}
            className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1"
          >
            Custom Section Heading
          </label>
          <input
            id={`custom-section-title-${section.id}`}
            type="text"
            value={section.title}
            onChange={(e) => onUpdateSection({ ...section, title: e.target.value })}
            placeholder="e.g. Open Source, Speaking, Patents, Volunteering"
            className="w-full max-w-md bg-[#FAF8F5] border border-[#121212] px-3 py-1.5 font-serif-display text-lg font-bold italic text-[#121212] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={addEntry}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#121212] hover:bg-[#2A2A2A] text-[#F4F1EA] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#121212] shadow-[2px_2px_0px_0px_#121212] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Entry</span>
          </button>
          <button
            type="button"
            onClick={onDeleteSection}
            className="flex items-center gap-1 px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#FEF2F2] text-[#991B1B] text-xs font-sans font-bold uppercase tracking-[0.1em] border border-[#991B1B] cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Section</span>
          </button>
        </div>
      </div>

      {section.entries.length === 0 ? (
        <div className="bg-[#FAF8F5] border border-dashed border-[#121212]/40 p-6 text-center text-xs font-editorial-body italic text-[#121212]/70">
          No entries in "{section.title || 'Custom Section'}" yet. Click "Add Entry" to create one.
        </div>
      ) : (
        <div className="space-y-5">
          {section.entries.map((entry, idx) => (
            <div
              key={entry.id}
              className="bg-[#FAF8F5] border border-[#121212] p-5 shadow-[3px_3px_0px_0px_#121212] space-y-4"
            >
              <EntityCardHeader
                idBadge={entry.id}
                title={entry.title}
                index={idx}
                total={section.entries.length}
                entityNoun="Entry"
                onMoveUp={() =>
                  onUpdateSection({
                    ...section,
                    entries: moveArrayItem(section.entries, idx, -1),
                  })
                }
                onMoveDown={() =>
                  onUpdateSection({
                    ...section,
                    entries: moveArrayItem(section.entries, idx, 1),
                  })
                }
                onDelete={() =>
                  onUpdateSection({
                    ...section,
                    entries: removeArrayItem(section.entries, idx),
                  })
                }
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    Entry Title *
                  </label>
                  <input
                    type="text"
                    value={entry.title}
                    onChange={(e) => updateEntry(idx, (cur) => ({ ...cur, title: e.target.value }))}
                    placeholder="e.g. Kubernetes SIG Maintainer"
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    Subtitle / Role / Venue
                  </label>
                  <input
                    type="text"
                    value={entry.subtitle || ''}
                    onChange={(e) =>
                      updateEntry(idx, (cur) => ({ ...cur, subtitle: e.target.value }))
                    }
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    Location
                  </label>
                  <input
                    type="text"
                    value={entry.location || ''}
                    onChange={(e) =>
                      updateEntry(idx, (cur) => ({ ...cur, location: e.target.value }))
                    }
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs text-[#121212] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    Single Date
                  </label>
                  <input
                    type="text"
                    value={entry.date || ''}
                    onChange={(e) => updateEntry(idx, (cur) => ({ ...cur, date: e.target.value }))}
                    placeholder="2025-04"
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                    Start Date
                  </label>
                  <input
                    type="text"
                    value={entry.startDate || ''}
                    onChange={(e) =>
                      updateEntry(idx, (cur) => ({ ...cur, startDate: e.target.value }))
                    }
                    placeholder="2024-01"
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]">
                      End Date
                    </label>
                    <label className="flex items-center gap-1 text-[10px] font-sans text-[#121212] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(entry.isCurrent)}
                        onChange={(e) =>
                          updateEntry(idx, (cur) => ({
                            ...cur,
                            isCurrent: e.target.checked,
                            endDate: e.target.checked ? '' : cur.endDate,
                          }))
                        }
                      />
                      <span>Current</span>
                    </label>
                  </div>
                  <input
                    type="text"
                    value={entry.endDate || ''}
                    disabled={Boolean(entry.isCurrent)}
                    onChange={(e) =>
                      updateEntry(idx, (cur) => ({ ...cur, endDate: e.target.value }))
                    }
                    placeholder={entry.isCurrent ? 'Present' : '2025-06'}
                    className="w-full bg-[#FAF8F5] border border-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#121212] disabled:bg-[#EAE6DC] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] block mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={entry.description || ''}
                  onChange={(e) =>
                    updateEntry(idx, (cur) => ({ ...cur, description: e.target.value }))
                  }
                  className="w-full bg-[#FAF8F5] border border-[#121212] p-2 text-xs text-[#121212] focus:outline-none"
                />
              </div>

              <CommaListInput
                label="Technologies (Comma-separated)"
                values={entry.technologies}
                onChange={(nextTech) =>
                  updateEntry(idx, (cur) => ({ ...cur, technologies: nextTech }))
                }
              />

              <BulletListEditor
                label="Highlights"
                addLabel="Add Highlight"
                bullets={entry.highlights}
                onChange={(nextHighlights) =>
                  updateEntry(idx, (cur) => ({ ...cur, highlights: nextHighlights }))
                }
              />

              {/* Nested Entry Links */}
              <div className="space-y-2 pt-2 border-t border-[#121212]/20">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212]">
                    Nested Entry Links
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateEntry(idx, (cur) => ({
                        ...cur,
                        links: [
                          ...cur.links,
                          { id: createTempEntityId('clink'), label: '', url: '' },
                        ],
                      }))
                    }
                    className="text-[10px] font-sans font-bold uppercase tracking-wider text-[#121212] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Entry Link
                  </button>
                </div>

                {entry.links.map((link, lIdx) => (
                  <div
                    key={link.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center bg-[#F4F1EA] p-2 border border-[#121212]/30"
                  >
                    <input
                      type="text"
                      value={link.label}
                      placeholder="Label (e.g. Slides)"
                      onChange={(e) =>
                        updateEntry(idx, (cur) => ({
                          ...cur,
                          links: updateArrayItem(cur.links, lIdx, (l) => ({
                            ...l,
                            label: e.target.value,
                          })),
                        }))
                      }
                      className="md:col-span-4 bg-[#FAF8F5] border border-[#121212] px-2 py-1 text-xs text-[#121212]"
                    />
                    <input
                      type="url"
                      value={link.url}
                      placeholder="https://..."
                      onChange={(e) =>
                        updateEntry(idx, (cur) => ({
                          ...cur,
                          links: updateArrayItem(cur.links, lIdx, (l) => ({
                            ...l,
                            url: e.target.value,
                          })),
                        }))
                      }
                      className="md:col-span-6 bg-[#FAF8F5] border border-[#121212] px-2 py-1 text-xs font-mono text-[#121212]"
                    />
                    <div className="md:col-span-2 flex justify-end gap-1">
                      <button
                        type="button"
                        disabled={lIdx === 0}
                        onClick={() =>
                          updateEntry(idx, (cur) => ({
                            ...cur,
                            links: moveArrayItem(cur.links, lIdx, -1),
                          }))
                        }
                        className="p-1 text-[#121212]/60 hover:text-[#121212] disabled:opacity-30 cursor-pointer"
                        aria-label={`Move nested link ${lIdx + 1} up`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={lIdx === entry.links.length - 1}
                        onClick={() =>
                          updateEntry(idx, (cur) => ({
                            ...cur,
                            links: moveArrayItem(cur.links, lIdx, 1),
                          }))
                        }
                        className="p-1 text-[#121212]/60 hover:text-[#121212] disabled:opacity-30 cursor-pointer"
                        aria-label={`Move nested link ${lIdx + 1} down`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateEntry(idx, (cur) => ({
                            ...cur,
                            links: removeArrayItem(cur.links, lIdx),
                          }))
                        }
                        className="p-1 text-[#121212]/60 hover:text-red-700 cursor-pointer"
                        aria-label={`Delete nested link ${lIdx + 1}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
