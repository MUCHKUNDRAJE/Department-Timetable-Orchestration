'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  Plus,
  User,
  MapPin,
  FlaskConical,
  Clock,
  Coffee,
  Calendar,
  Copy,
  ClipboardPaste,
  X,
  Share2,
} from 'lucide-react';
import { useTimetableStore } from '@/lib/store';
import { DAYS, TIME_SLOTS } from '@/lib/constants';
import { Day, Assignment } from '@/types/timetable';
import { cn, getSubjectInitials, getFacultyInitials, getVenueDisplay, isLabAssignment } from '@/lib/utils';
import { toast } from '@/lib/toast';
import {
  checkAssignmentConflict,
  getFacultyAvailabilityForSlot,
  getLabAvailabilityForSlot,
  getRoomAvailabilityForSlot,
} from '@/lib/conflict-checker';

export function ScheduleGrid() {
  const selectedTargetType = useTimetableStore((s) => s.selectedTargetType);
  const selectedTargetId = useTimetableStore((s) => s.selectedTargetId);
  const assignments = useTimetableStore((s) => s.assignments);
  const faculty = useTimetableStore((s) => s.faculty);
  const subjects = useTimetableStore((s) => s.subjects);
  const rooms = useTimetableStore((s) => s.rooms);
  const labs = useTimetableStore((s) => s.labs);
  const classes = useTimetableStore((s) => s.classes);
  const openSlotEditor = useTimetableStore((s) => s.openSlotEditor);
  const copiedSlot = useTimetableStore((s) => s.copiedSlot);
  const copySlot = useTimetableStore((s) => s.copySlot);
  const clearCopiedSlot = useTimetableStore((s) => s.clearCopiedSlot);
  const addAssignment = useTimetableStore((s) => s.addAssignment);

  const currentTargets =
    selectedTargetType === 'class'
      ? classes
      : selectedTargetType === 'lab'
      ? labs
      : rooms;

  // Filter assignments relevant to this selected target
  const relevantAssignments = assignments.filter((a) => {
    if (selectedTargetType === 'class') {
      return (a.targetType === 'class' && a.targetId === selectedTargetId) || a.classId === selectedTargetId;
    }
    if (selectedTargetType === 'lab') {
      return (
        (a.targetType === 'lab' && a.targetId === selectedTargetId) ||
        a.labId === selectedTargetId ||
        Boolean(a.labBatches?.some((b) => b.labId === selectedTargetId)) ||
        Boolean(a.advancedLabSubjects?.some((g) => g.batches.some((b) => b.labId === selectedTargetId)))
      );
    }
    return (
      (a.targetType === 'room' && a.targetId === selectedTargetId) ||
      a.roomId === selectedTargetId ||
      Boolean(a.multiSubjects?.some((m) => m.roomId === selectedTargetId))
    );
  });

  // Helper to find assignment starting at a given day and slot
  const getAssignmentAt = (day: Day, slotId: number): Assignment | undefined => {
    return relevantAssignments.find((a) => a.day === day && a.startSlot === slotId);
  };

  // Helper to get combined attending class names if multiple classes share the exact slot
  const getSharedClassLabel = (day: Day, slotId: number, assignment: Assignment): string => {
    const matches = relevantAssignments.filter(
      (a) => a.day === day && a.startSlot === slotId && (assignment.sharedGroupId ? a.sharedGroupId === assignment.sharedGroupId : a.id === assignment.id)
    );
    const classIds = Array.from(
      new Set(
        matches
          .map((m) => (m.targetType === 'class' ? m.targetId : m.classId))
          .filter(Boolean) as string[]
      )
    );
    if (classIds.length === 0 && assignment.sharedClassIds?.length) {
      classIds.push(...assignment.sharedClassIds);
    }
    const names = classIds
      .map((cid) => classes.find((c) => c.id === cid)?.name)
      .filter(Boolean) as string[];
    if (names.length <= 1) return names[0]?.split(' ')[0] || '';
    return names.map((n) => n.split(' ').slice(-2).join('')).join(', ');
  };

  // Helper to copy an existing slot into clipboard
  const handleCopyAssignment = (e: React.MouseEvent, assignment: Assignment) => {
    e.stopPropagation();
    let label = `${assignment.day} ${TIME_SLOTS[assignment.startSlot]?.shortLabel || ''}`;
    if (assignment.isRecess) {
      label = `Recess (${assignment.day} ${TIME_SLOTS[assignment.startSlot]?.shortLabel || ''})`;
    } else if (assignment.advancedLabSubjects?.length) {
      const sNames = assignment.advancedLabSubjects
        .map((g) => getSubjectInitials(subjects.find((s) => s.id === g.subjectId)))
        .join('/');
      label = `Adv Lab ${sNames} (${assignment.day})`;
    } else if (assignment.labBatches?.length) {
      const s = subjects.find((sub) => sub.id === (assignment.labBatches?.[0]?.subjectId || assignment.subjectId));
      label = `4B Lab ${s ? getSubjectInitials(s) : ''} (${assignment.day})`;
    } else if (assignment.multiSubjects?.length) {
      const sNames = assignment.multiSubjects
        .map((m) => getSubjectInitials(subjects.find((s) => s.id === m.subjectId)))
        .join('/');
      label = `Multi ${sNames} (${assignment.day})`;
    } else if (assignment.subjectId) {
      const s = subjects.find((sub) => sub.id === assignment.subjectId);
      label = `${s ? getSubjectInitials(s) : 'Slot'} (${assignment.duration}h • ${assignment.day})`;
    }
    copySlot(assignment, label);
    toast.success('Slot Copied', `${label} copied to clipboard. Click Paste on any open slot.`);
  };

  // Helper to paste copied slot directly into an empty slot
  const handlePasteAtSlot = async (e: React.MouseEvent, day: Day, slotId: number) => {
    e.stopPropagation();
    if (!copiedSlot) return;

    const dur = copiedSlot.duration || 1;
    if (dur === 2 && slotId >= 7) {
      toast.error('Cannot Paste 2-Hour Slot', 'A 2-hour session cannot start at the 4:00 PM - 5:00 PM slot.');
      return;
    }

    // Check if target is already occupied across [slotId, slotId + dur)
    const targetConflict = relevantAssignments.find(
      (a) => a.day === day && Math.max(slotId, a.startSlot) < Math.min(slotId + dur, a.startSlot + a.duration)
    );
    if (targetConflict) {
      toast.error('Target Slot Busy', 'The destination time range overlaps with an already scheduled session.');
      return;
    }

    // Determine target class IDs (replicate if copied slot was shared across classes and we are in class view)
    const shareClassTargets =
      selectedTargetType === 'class' && copiedSlot.sharedClassIds && copiedSlot.sharedClassIds.length > 1
        ? Array.from(new Set([selectedTargetId, ...copiedSlot.sharedClassIds]))
        : [selectedTargetId];

    // Check class availability for any replicated shared classes
    if (shareClassTargets.length > 1) {
      const busyClasses = shareClassTargets.filter((cid) =>
        assignments.some(
          (a) =>
            a.day === day &&
            ((a.targetType === 'class' && a.targetId === cid) || a.classId === cid) &&
            Math.max(slotId, a.startSlot) < Math.min(slotId + dur, a.startSlot + a.duration)
        )
      );
      if (busyClasses.length > 0) {
        const busyNames = busyClasses
          .map((cid) => classes.find((c) => c.id === cid)?.name || cid)
          .join(', ');
        toast.error('Paste Conflict', `${busyNames} already has a session at ${day} Slot ${slotId + 1}. Opening editor.`);
        openSlotEditor(day, slotId, dur, undefined, true);
        return;
      }
    }

    // Validate conflicts before saving directly
    const errors: string[] = [];
    const facAvail = getFacultyAvailabilityForSlot(day, slotId, dur, assignments, faculty, undefined, subjects, classes, labs, rooms);
    const roomAvail = getRoomAvailabilityForSlot(day, slotId, dur, assignments, rooms, undefined, subjects, classes, faculty);
    const labAvail = getLabAvailabilityForSlot(day, slotId, dur, assignments, labs, undefined, subjects, classes, faculty);

    if (copiedSlot.isRecess) {
      // No resource conflicts for recess
    } else if (copiedSlot.advancedLabSubjects && copiedSlot.advancedLabSubjects.length > 0) {
      for (const grp of copiedSlot.advancedLabSubjects) {
        for (const b of grp.batches) {
          if (b.facultyId) {
            const fa = facAvail.find((x) => x.faculty.id === b.facultyId);
            if (fa && !fa.isAvailable) errors.push(`${fa.faculty.name}: ${fa.conflictReason}`);
          }
          if (b.labId) {
            const la = labAvail.find((x) => x.lab.id === b.labId);
            if (la && !la.isAvailable) errors.push(`${la.lab.name}: ${la.conflictReason}`);
          }
        }
      }
    } else if (copiedSlot.labBatches && copiedSlot.labBatches.length > 0) {
      for (const b of copiedSlot.labBatches) {
        if (b.facultyId) {
          const fa = facAvail.find((x) => x.faculty.id === b.facultyId);
          if (fa && !fa.isAvailable) errors.push(`Batch ${b.id} (${fa.faculty.name}): ${fa.conflictReason}`);
        }
        if (b.labId) {
          const la = labAvail.find((x) => x.lab.id === b.labId);
          if (la && !la.isAvailable) errors.push(`Batch ${b.id} (${la.lab.name}): ${la.conflictReason}`);
        }
      }
    } else if (copiedSlot.multiSubjects && copiedSlot.multiSubjects.length > 0) {
      copiedSlot.multiSubjects.forEach((m, idx) => {
        if (m.facultyId) {
          const fa = facAvail.find((x) => x.faculty.id === m.facultyId);
          if (fa && !fa.isAvailable) errors.push(`Subject ${idx + 1} (${fa.faculty.name}): ${fa.conflictReason}`);
        }
        if (m.roomId) {
          const ra = roomAvail.find((x) => x.room.id === m.roomId);
          if (ra && !ra.isAvailable) errors.push(`Subject ${idx + 1} (${ra.room.name}): ${ra.conflictReason}`);
        }
      });
    } else {
      const check = checkAssignmentConflict({
        assignments,
        facultyList: faculty,
        classList: classes,
        labList: labs,
        roomList: rooms,
        subjectList: subjects,
        assignmentToValidate: {
          day,
          startSlot: slotId,
          duration: dur,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId: copiedSlot.facultyId || '',
          subjectId: copiedSlot.subjectId || '',
          roomId: selectedTargetType === 'class' ? copiedSlot.roomId : undefined,
          labId: selectedTargetType === 'class' ? copiedSlot.labId : undefined,
          classId: selectedTargetType !== 'class' ? copiedSlot.classId : undefined,
        },
      });
      if (check.hasConflict) {
        errors.push(...check.errors);
      }
    }

    if (errors.length > 0) {
      toast.error('Paste Conflict — Opening Editor', errors[0]);
      openSlotEditor(day, slotId, dur, undefined, true);
      return;
    }

    try {
      const newSharedGroupId =
        shareClassTargets.length > 1
          ? `shr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
          : undefined;

      for (const targetClsId of shareClassTargets) {
        await addAssignment({
          day,
          startSlot: slotId,
          duration: dur,
          targetType: selectedTargetType === 'class' ? 'class' : selectedTargetType,
          targetId: selectedTargetType === 'class' ? targetClsId : selectedTargetId,
          classId: selectedTargetType !== 'class' ? copiedSlot.classId : undefined,
          facultyId: copiedSlot.isRecess ? '' : (copiedSlot.facultyId || ''),
          subjectId: copiedSlot.isRecess ? '' : (copiedSlot.subjectId || ''),
          roomId: selectedTargetType === 'class' ? copiedSlot.roomId : undefined,
          labId: selectedTargetType === 'class' ? copiedSlot.labId : undefined,
          labBatches: copiedSlot.labBatches,
          multiSubjects: copiedSlot.multiSubjects,
          advancedLabSubjects: copiedSlot.advancedLabSubjects,
          sharedGroupId: newSharedGroupId,
          sharedClassIds: newSharedGroupId ? shareClassTargets : undefined,
          isRecess: Boolean(copiedSlot.isRecess),
        });
      }

      toast.success(
        'Slot Pasted',
        `${copiedSlot.sourceLabel} pasted to ${day} ${TIME_SLOTS[slotId]?.shortLabel || ''}${shareClassTargets.length > 1 ? ` (${shareClassTargets.length} classes)` : ''}.`
      );
    } catch (err: any) {
      toast.error('Paste Failed', err.message || 'Could not paste slot.');
    }
  };

  // Helper to check if a slot is covered by a 2-hour lab that started at slotId - 1
  const isSlotCoveredByPreviousLab = (day: Day, slotId: number): boolean => {
    if (slotId === 0) return false;
    const prevAssignment = relevantAssignments.find(
      (a) => a.day === day && a.startSlot === slotId - 1 && a.duration === 2
    );
    return !!prevAssignment;
  };

  if (currentTargets.length === 0) {
    return (
      <div className="bg-surface border border-border rounded-2xl p-12 text-center shadow-subtle space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-primary-light text-primary mx-auto flex items-center justify-center">
          <Calendar className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-foreground">
          No {selectedTargetType === 'class' ? 'Classes' : selectedTargetType === 'lab' ? 'Labs' : 'Rooms'} Created Yet
        </h3>
        <p className="text-xs text-muted-foreground max-w-md mx-auto">
          The database is currently empty. Visit the Manage Data studio to add your institution&apos;s classes, laboratories, classrooms, and faculty to begin scheduling.
        </p>
        <div className="pt-2">
          <Link
            href="/data"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold shadow-xs hover:bg-primary-hover transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Master Data in Manage Data Studio
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {copiedSlot && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-indigo-950 font-semibold">
            <ClipboardPaste className="w-4 h-4 text-indigo-600 shrink-0" />
            <span>
              Clipboard Ready: <strong className="font-mono">{copiedSlot.sourceLabel}</strong> ({copiedSlot.duration}h)
            </span>
            <span className="text-[11px] text-indigo-700 hidden sm:inline">
              — Click <strong>Paste</strong> on any open slot to schedule it there
            </span>
          </div>
          <button
            type="button"
            onClick={clearCopiedSlot}
            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-white transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Clear Clipboard
          </button>
        </div>
      )}

      <div className="bg-surface border border-border rounded-2xl shadow-subtle overflow-hidden">
      {/* Horizontally scrollable container for responsiveness */}
      <div className="overflow-x-auto">
        <div className="min-w-[1080px]">
          {/* Header Row: Locked uniform columns for Day & 8 Time Slots */}
          <div className="grid grid-cols-[100px_repeat(8,minmax(120px,1fr))] bg-surface-subtle border-b border-border text-xs font-semibold text-muted-foreground">
            <div className="p-3 flex items-center justify-center border-r border-border font-bold uppercase tracking-wider text-[11px] text-foreground shrink-0">
              Day \ Time
            </div>
            {TIME_SLOTS.map((slot) => (
              <div
                key={slot.id}
                className="p-2.5 text-center border-r border-border last:border-r-0 flex flex-col items-center justify-center gap-0.5 min-w-0 overflow-hidden"
              >
                <span className="font-mono text-foreground font-bold text-xs tracking-tight">
                  {slot.shortLabel}
                </span>
                <span className="text-[10px] text-muted tracking-tight truncate">
                  {slot.start} - {slot.end}
                </span>
              </div>
            ))}
          </div>

          {/* 6 Day Rows with strictly matching column templates */}
          {DAYS.map((day) => {
            return (
              <div
                key={day}
                className="grid grid-cols-[100px_repeat(8,minmax(120px,1fr))] border-b border-border last:border-b-0 min-h-[96px]"
              >
                {/* Day Header Column */}
                <div className="p-3 bg-surface-subtle/60 border-r border-border flex flex-col items-center justify-center gap-1 font-bold text-sm text-foreground shrink-0 select-none">
                  <span className="tracking-wide uppercase text-xs">{day}</span>
                  <div className="w-1.5 h-1.5 rounded-full bg-accent" />
                </div>

                {/* 8 Uniform Slot Cells */}
                {TIME_SLOTS.map((slot) => {
                  const assignment = getAssignmentAt(day, slot.id);
                  const isCovered = isSlotCoveredByPreviousLab(day, slot.id);

                  // If covered by the prior slot's 2-hour duration, don't render a separate cell
                  if (isCovered) {
                    return null;
                  }

                  const isLab = assignment ? isLabAssignment(assignment, subjects) : false;
                  const assignedFaculty = faculty.find((f) => f.id === assignment?.facultyId);
                  const assignedSubject = subjects.find((s) => s.id === assignment?.subjectId);
                  const assignedRoom = rooms.find((r) => r.id === assignment?.roomId);
                  const assignedLab = labs.find((l) => l.id === assignment?.labId);
                  const attendingClass = classes.find((c) => c.id === assignment?.classId);
                  const sharedClassLabel = assignment ? getSharedClassLabel(day, slot.id, assignment) : '';
                  const isSharedSlot = Boolean(assignment?.sharedGroupId || (assignment?.sharedClassIds && assignment.sharedClassIds.length > 1));

                  if (assignment) {
                    if (assignment.isRecess) {
                      return (
                        <div
                          key={`${day}-${slot.id}`}
                          className="p-1.5 border-r border-border last:border-r-0 relative flex flex-col min-w-0 overflow-hidden col-span-1 bg-surface"
                        >
                          <motion.div
                            whileHover={{ scale: 1.02, y: -1 }}
                            transition={{ duration: 0.15 }}
                            onClick={() => openSlotEditor(day, slot.id, assignment.duration, assignment.id)}
                            title={`Recess / Break Session (${TIME_SLOTS[slot.id]?.start} - ${TIME_SLOTS[slot.id]?.end})`}
                            className="w-full h-[84px] min-h-[84px] max-h-[84px] rounded-xl p-2 flex flex-col justify-between cursor-pointer border transition-all duration-150 relative group min-w-0 overflow-hidden select-none bg-emerald-100/90 border-emerald-400 hover:border-emerald-500 hover:shadow-card text-black"
                          >
                            {/* Top Row: RECESS Badge + Copy + Time */}
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <span className="font-mono text-[11px] font-black px-1.5 py-0.5 rounded tracking-wider shadow-xs shrink-0 bg-emerald-700 text-white uppercase">
                                RECESS
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  title="Copy Slot"
                                  onClick={(e) => handleCopyAssignment(e, assignment)}
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-white/80 hover:bg-white text-emerald-900 transition-opacity"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                </button>
                                <span className="text-[10px] font-mono text-emerald-900 flex items-center gap-0.5 opacity-80 group-hover:opacity-100 shrink-0 font-bold">
                                  <Clock className="w-2.5 h-2.5" />
                                  {TIME_SLOTS[slot.id]?.shortLabel}
                                </span>
                              </div>
                            </div>

                            {/* Middle Row: Coffee / Break indicator + bold black text */}
                            <div className="my-auto flex items-center justify-between gap-1 font-mono text-[11px] font-bold text-black min-w-0">
                              <div className="flex items-center gap-1.5 text-emerald-950 truncate">
                                <Coffee className="w-3.5 h-3.5 shrink-0 text-emerald-800" />
                                <span className="truncate font-black text-black text-[11px]">Recess / Lunch</span>
                              </div>
                            </div>

                            {/* Bottom Row: Status note */}
                            <div className="flex items-center justify-between text-[9px] text-emerald-900 font-mono border-t border-emerald-300 pt-0.5 min-w-0 font-semibold">
                              <span className="truncate">Institutional Break</span>
                              {selectedTargetType !== 'class' && attendingClass && (
                                <span className="text-emerald-950 font-bold truncate max-w-[65px]">
                                  {attendingClass.name.split(' ')[0]}
                                </span>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      );
                    }

                    const isAdvLab = isLab && assignment.advancedLabSubjects && assignment.advancedLabSubjects.length > 0;

                    if (isAdvLab && assignment.advancedLabSubjects) {
                      const advGroups = assignment.advancedLabSubjects;
                      const groupSubjNames = advGroups.map((g) => {
                        const sub = subjects.find((s) => s.id === g.subjectId);
                        return sub ? getSubjectInitials(sub) : 'LAB';
                      });
                      const headerSubj = groupSubjNames.join(' / ');

                      const batchSummaries = advGroups.map((g, gIdx) => {
                        const sub = subjects.find((s) => s.id === g.subjectId);
                        const sInit = sub ? getSubjectInitials(sub) : `L${gIdx + 1}`;
                        const bA1 = g.batches.find((b) => b.id === 'A1');
                        const bA2 = g.batches.find((b) => b.id === 'A2');
                        const fA1 = bA1?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA1.facultyId)) : '—';
                        const fA2 = bA2?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA2.facultyId)) : '—';
                        return `${sInit}:A1[${fA1}],A2[${fA2}]`;
                      });

                      const usedLabNames = Array.from(
                        new Set(
                          advGroups.flatMap((g) =>
                            g.batches.map((b) => labs.find((l) => l.id === b.labId)?.name).filter(Boolean)
                          )
                        )
                      ).join(', ');

                      return (
                        <div
                          key={`${day}-${slot.id}`}
                          className="p-1.5 border-r border-border last:border-r-0 relative flex flex-col min-w-0 overflow-hidden col-span-2 bg-highlight-light/30"
                        >
                          <motion.div
                            whileHover={{ scale: 1.01, y: -1 }}
                            transition={{ duration: 0.15 }}
                            onClick={() => openSlotEditor(day, slot.id, assignment.duration, assignment.id)}
                            title={`Advanced Lab | ${batchSummaries.join(' | ')} | Labs: ${usedLabNames || 'Lab'}${sharedClassLabel ? ` | Classes: ${sharedClassLabel}` : ''}`}
                            className="w-full h-[84px] min-h-[84px] max-h-[84px] rounded-xl p-2 flex flex-col justify-between cursor-pointer border transition-all duration-150 relative group min-w-0 overflow-hidden select-none bg-gradient-to-r from-fuchsia-500/15 via-purple-500/10 to-indigo-500/15 border-highlight/50 hover:border-highlight hover:shadow-card"
                          >
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="font-mono text-[10.5px] font-black px-1.5 py-0.5 rounded tracking-wider shadow-xs truncate bg-highlight text-white uppercase">
                                  LAB - {headerSubj}
                                </span>
                                <span className="text-[8.5px] font-extrabold uppercase tracking-wider text-highlight bg-highlight/15 px-1 py-0.5 rounded shrink-0">
                                  Adv {advGroups.length}S
                                </span>
                                {isSharedSlot && (
                                  <span className="text-[8.5px] font-extrabold uppercase text-sky-800 bg-sky-100 border border-sky-300 px-1 py-0.2 rounded shrink-0 flex items-center gap-0.5">
                                    <Share2 className="w-2 h-2" />
                                    {assignment.sharedClassIds?.length || 2}C
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  title="Copy Slot"
                                  onClick={(e) => handleCopyAssignment(e, assignment)}
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-white/80 hover:bg-white text-foreground transition-opacity"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                </button>
                                <span className="text-[10px] font-mono text-muted flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                                  <Clock className="w-2.5 h-2.5" />
                                  {TIME_SLOTS[slot.id]?.shortLabel}
                                </span>
                              </div>
                            </div>

                            <div className="my-auto flex items-center justify-between gap-1 font-mono text-[9.5px] font-bold text-foreground min-w-0">
                              <div className="flex items-center gap-1 text-primary truncate tracking-tight">
                                <User className="w-3 h-3 shrink-0 opacity-80" />
                                <span className="truncate">{batchSummaries.join(' | ')}</span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[9.5px] text-muted-foreground font-mono border-t border-border/60 pt-0.5 min-w-0">
                              <div className="flex items-center gap-1 truncate">
                                <FlaskConical className="w-2.5 h-2.5 shrink-0 text-highlight" />
                                <span className="truncate font-semibold text-foreground">{usedLabNames || 'Lab'}</span>
                              </div>
                              {selectedTargetType !== 'class' && sharedClassLabel && (
                                <span className="text-primary font-bold truncate max-w-[90px] ml-auto">
                                  {sharedClassLabel}
                                </span>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      );
                    }

                    const isBatchLab = isLab && assignment.labBatches && assignment.labBatches.length > 0;

                    if (isBatchLab && assignment.labBatches) {
                      const bA1 = assignment.labBatches.find((b) => b.id === 'A1');
                      const bA2 = assignment.labBatches.find((b) => b.id === 'A2');
                      const bA3 = assignment.labBatches.find((b) => b.id === 'A3');
                      const bA4 = assignment.labBatches.find((b) => b.id === 'A4');

                      const sA1 = subjects.find((s) => s.id === bA1?.subjectId);
                      const sA2 = subjects.find((s) => s.id === bA2?.subjectId);
                      const sA3 = subjects.find((s) => s.id === bA3?.subjectId);
                      const sA4 = subjects.find((s) => s.id === bA4?.subjectId);

                      const initA1 = sA1 ? getSubjectInitials(sA1) : 'LAB';
                      const initA2 = sA2 ? getSubjectInitials(sA2) : initA1;
                      const initA3 = sA3 ? getSubjectInitials(sA3) : initA1;
                      const initA4 = sA4 ? getSubjectInitials(sA4) : initA1;

                      const g1Subj = Array.from(new Set([initA1, initA2].filter(Boolean))).join('/');
                      const g2Subj = Array.from(new Set([initA3, initA4].filter(Boolean))).join('/');
                      const headerSubj = g1Subj === g2Subj ? g1Subj : `${g1Subj} / ${g2Subj}`;

                      const facA1 = bA1?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA1.facultyId)) : '—';
                      const facA2 = bA2?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA2.facultyId)) : '—';
                      const facA3 = bA3?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA3.facultyId)) : '—';
                      const facA4 = bA4?.facultyId ? getFacultyInitials(faculty.find((f) => f.id === bA4.facultyId)) : '—';

                      const getCleanLabName = (labId?: string) => {
                        if (labId) {
                          const l = labs.find((item) => item.id === labId);
                          if (l) return l.name;
                        }
                        return 'Lab';
                      };

                      const labA1 = getCleanLabName(bA1?.labId);
                      const labA2 = getCleanLabName(bA2?.labId);
                      const labA3 = getCleanLabName(bA3?.labId);
                      const labA4 = getCleanLabName(bA4?.labId);
                      const g1Labs = Array.from(new Set([labA1, labA2])).join(', ');
                      const g2Labs = Array.from(new Set([labA3, labA4])).join(', ');

                      return (
                        <div
                          key={`${day}-${slot.id}`}
                          className="p-1.5 border-r border-border last:border-r-0 relative flex flex-col min-w-0 overflow-hidden col-span-2 bg-highlight-light/30"
                        >
                          <motion.div
                            whileHover={{ scale: 1.01, y: -1 }}
                            transition={{ duration: 0.15 }}
                            onClick={() => openSlotEditor(day, slot.id, assignment.duration, assignment.id)}
                            title={`4-Batch Practical Slot | A1[${facA1}], A2[${facA2}], A3[${facA3}], A4[${facA4}] | Labs: ${labA1}, ${labA2}, ${labA3}, ${labA4}`}
                            className="w-full h-[84px] min-h-[84px] max-h-[84px] rounded-xl p-2 flex flex-col justify-between cursor-pointer border transition-all duration-150 relative group min-w-0 overflow-hidden select-none bg-gradient-to-r from-pink-500/15 via-purple-500/10 to-indigo-500/15 border-highlight/50 hover:border-highlight hover:shadow-card"
                          >
                            {/* Top Row: LAB - Subject Initials + Time */}
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono text-[11px] font-black px-1.5 py-0.5 rounded tracking-wider shadow-xs shrink-0 bg-highlight text-white uppercase">
                                  LAB - {headerSubj}
                                </span>
                                <span className="text-[9px] font-extrabold uppercase tracking-wider text-highlight bg-highlight/15 px-1 py-0.5 rounded shrink-0">
                                  4 Batches
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  title="Copy Slot"
                                  onClick={(e) => handleCopyAssignment(e, assignment)}
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-white/80 hover:bg-white text-foreground transition-opacity"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                </button>
                                <span className="text-[10px] font-mono text-muted flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                                  <Clock className="w-2.5 h-2.5" />
                                  {TIME_SLOTS[slot.id]?.shortLabel}
                                </span>
                              </div>
                            </div>

                            {/* Middle Row: A1[faculty], A2[faculty] / A3[faculty], A4[faculty] */}
                            <div className="my-auto flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-foreground min-w-0">
                              <div className="flex items-center gap-1 text-primary truncate tracking-tight">
                                <User className="w-3 h-3 shrink-0 opacity-80" />
                                <span className="truncate">
                                  A1[{facA1}], A2[{facA2}] <span className="text-muted-foreground font-normal">/</span> A3[{facA3}], A4[{facA4}]
                                </span>
                              </div>
                            </div>

                            {/* Bottom Row: Labs Only */}
                            <div className="flex items-center justify-between text-[9.5px] text-muted-foreground font-mono border-t border-border/60 pt-0.5 min-w-0">
                              <div className="flex items-center gap-1 truncate">
                                <FlaskConical className="w-2.5 h-2.5 shrink-0 text-highlight" />
                                <span className="truncate font-semibold text-foreground">
                                  {g1Labs} <span className="text-muted font-normal">/</span> {g2Labs}
                                </span>
                              </div>
                              {selectedTargetType !== 'class' && attendingClass && (
                                <span className="text-primary font-bold truncate max-w-[65px] ml-auto">
                                  {attendingClass.name.split(' ')[0]}
                                </span>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      );
                    }

                    const isMultiSubject =
                      !isLab && assignment.multiSubjects && assignment.multiSubjects.length > 0;

                    if (isMultiSubject && assignment.multiSubjects) {
                      const msEntries = assignment.multiSubjects.map((m) => {
                        const subjObj = subjects.find((s) => s.id === m.subjectId);
                        const facObj = m.facultyId ? faculty.find((f) => f.id === m.facultyId) : undefined;
                        const roomObj = m.roomId ? rooms.find((r) => r.id === m.roomId) : undefined;
                        return {
                          abbr: subjObj ? getSubjectInitials(subjObj) : 'SUB',
                          code: subjObj?.code || '',
                          name: subjObj?.name || 'Subject',
                          facInit: facObj ? getFacultyInitials(facObj) : '',
                          roomName: roomObj?.name || '',
                        };
                      });

                      const combinedSubjects = msEntries.map((e) => e.abbr).join(' / ');
                      const combinedCodes = msEntries.map((e) => e.code).filter(Boolean).join(' / ');
                      const combinedFaculties = Array.from(
                        new Set(msEntries.map((e) => e.facInit).filter(Boolean))
                      ).join(', ');
                      const combinedRooms = Array.from(
                        new Set(msEntries.map((e) => e.roomName).filter(Boolean))
                      ).join(', ');

                      const tooltipParts = msEntries.map(
                        (e) =>
                          `${e.name}${e.code ? ` (${e.code})` : ''}${e.facInit ? ` [${e.facInit}]` : ''}${e.roomName ? ` @ ${e.roomName}` : ''}`
                      );

                      return (
                        <div
                          key={`${day}-${slot.id}`}
                          className="p-1.5 border-r border-border last:border-r-0 relative flex flex-col min-w-0 overflow-hidden col-span-1 bg-surface"
                        >
                          <motion.div
                            whileHover={{ scale: 1.02, y: -1 }}
                            transition={{ duration: 0.15 }}
                            onClick={() => openSlotEditor(day, slot.id, assignment.duration, assignment.id)}
                            title={`Multi-Subject (1 Hr) | ${tooltipParts.join(' | ')}`}
                            className="w-full h-[84px] min-h-[84px] max-h-[84px] rounded-xl p-2 flex flex-col justify-between cursor-pointer border transition-all duration-150 relative group min-w-0 overflow-hidden select-none bg-gradient-to-br from-violet-500/15 via-indigo-500/10 to-sky-500/10 border-violet-400/50 hover:border-violet-500 hover:shadow-card"
                          >
                            {/* Top Row: Combined Subject Initials + Count Badge + Time */}
                            <div className="flex items-center justify-between gap-1 min-w-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="font-mono text-[10.5px] font-black px-1.5 py-0.5 rounded tracking-tight shadow-xs truncate bg-violet-600 text-white">
                                  {combinedSubjects}
                                </span>
                                <span className="text-[8.5px] font-extrabold uppercase text-violet-800 bg-violet-200/80 px-1 py-0.2 rounded shrink-0">
                                  {msEntries.length}S
                                </span>
                                {isSharedSlot && (
                                  <span className="text-[8px] font-extrabold uppercase text-sky-800 bg-sky-100 border border-sky-300 px-1 py-0.2 rounded shrink-0 flex items-center gap-0.5">
                                    <Share2 className="w-2 h-2" />
                                    {assignment.sharedClassIds?.length || 2}C
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  title="Copy Slot"
                                  onClick={(e) => handleCopyAssignment(e, assignment)}
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-white/80 hover:bg-white text-foreground transition-opacity"
                                >
                                  <Copy className="w-2.5 h-2.5" />
                                </button>
                                <span className="text-[10px] font-mono text-muted flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                                  <Clock className="w-2.5 h-2.5" />
                                  {TIME_SLOTS[slot.id]?.shortLabel}
                                </span>
                              </div>
                            </div>

                            {/* Middle Row: Faculties & Rooms */}
                            <div className="my-auto flex items-center justify-between gap-1 font-mono text-[10px] font-bold text-foreground min-w-0">
                              {combinedFaculties && (
                                <div className="flex items-center gap-0.5 text-primary truncate">
                                  <User className="w-2.5 h-2.5 shrink-0 opacity-80" />
                                  <span className="truncate">{combinedFaculties}</span>
                                </div>
                              )}
                              {combinedRooms && (
                                <div className="flex items-center gap-0.5 text-muted-foreground truncate text-[9.5px] ml-auto">
                                  <MapPin className="w-2.5 h-2.5 shrink-0 text-muted" />
                                  <span className="truncate font-semibold">{combinedRooms}</span>
                                </div>
                              )}
                            </div>

                            {/* Bottom Row: Combined Codes & Class info */}
                            <div className="flex items-center justify-between text-[9px] text-muted font-mono border-t border-border/60 pt-0.5 min-w-0">
                              <span className="truncate">{combinedCodes || `${msEntries.length} Subjects`}</span>
                              {selectedTargetType !== 'class' && (sharedClassLabel || attendingClass) && (
                                <span className="text-primary font-bold truncate max-w-[75px]">
                                  {sharedClassLabel || attendingClass?.name.split(' ')[0]}
                                </span>
                              )}
                            </div>
                          </motion.div>
                        </div>
                      );
                    }

                    const subjectInitials =
                      assignment.subjectId && assignedSubject
                        ? getSubjectInitials(assignedSubject)
                        : assignedFaculty
                        ? getFacultyInitials(assignedFaculty)
                        : 'SUB';
                    const facultyInitials =
                      assignment.facultyId && assignedFaculty
                        ? getFacultyInitials(assignedFaculty)
                        : '';
                    const venueDisplay = isLab
                      ? (assignedLab ? getVenueDisplay(undefined, assignedLab) : 'Lab')
                      : !assignment.facultyId && !assignedRoom && !assignedLab
                      ? ''
                      : getVenueDisplay(assignedRoom, assignedLab);

                    const isDoubleSpan = assignment.duration === 2;
                    return (
                      <div
                        key={`${day}-${slot.id}`}
                        className={cn(
                          'p-1.5 border-r border-border last:border-r-0 relative flex flex-col min-w-0 overflow-hidden',
                          isDoubleSpan
                            ? isLab
                              ? 'col-span-2 bg-highlight-light/30'
                              : 'col-span-2 bg-primary-light/20'
                            : 'col-span-1 bg-surface'
                        )}
                      >
                        <motion.div
                          whileHover={{ scale: 1.02, y: -1 }}
                          transition={{ duration: 0.15 }}
                          onClick={() => openSlotEditor(day, slot.id, assignment.duration, assignment.id)}
                          title={`${assignedSubject?.name || 'Faculty Allocation'} (${assignedSubject?.code || 'No Subject'}) | Faculty: ${assignedFaculty?.name || 'No Faculty'} | Venue: ${assignedLab?.name || assignedRoom?.name || 'Classroom'}${sharedClassLabel ? ` | Classes: ${sharedClassLabel}` : ''}`}
                          className={cn(
                            'w-full h-[84px] min-h-[84px] max-h-[84px] rounded-xl p-2 flex flex-col justify-between cursor-pointer border transition-all duration-150 relative group min-w-0 overflow-hidden select-none',
                            isLab
                              ? 'bg-gradient-to-r from-pink-500/15 via-purple-500/10 to-indigo-500/15 border-highlight/50 hover:border-highlight hover:shadow-card'
                              : 'bg-primary-light/50 border-primary/25 hover:border-primary/70 hover:shadow-card'
                          )}
                        >
                          {/* Top Row: Subject initials + duration/shared indicator + Copy + Time */}
                          <div className="flex items-center justify-between gap-1 min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className={cn(
                                  'font-mono text-xs font-black px-1.5 py-0.5 rounded tracking-wider shadow-xs shrink-0',
                                  isLab ? 'bg-highlight text-white' : 'bg-primary text-white'
                                )}
                              >
                                {subjectInitials}
                              </span>
                              {isDoubleSpan && (
                                <span
                                  className={cn(
                                    'text-[9px] font-extrabold uppercase tracking-wider px-1 py-0.2 rounded shrink-0',
                                    isLab ? 'text-highlight bg-highlight/15' : 'text-primary bg-primary/15'
                                  )}
                                >
                                  {isLab ? '2h' : '2h Lec'}
                                </span>
                              )}
                              {isSharedSlot && (
                                <span className="text-[8px] font-extrabold uppercase text-sky-800 bg-sky-100 border border-sky-300 px-1 py-0.2 rounded shrink-0 flex items-center gap-0.5">
                                  <Share2 className="w-2 h-2" />
                                  {assignment.sharedClassIds?.length || 2}C
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="Copy Slot"
                                onClick={(e) => handleCopyAssignment(e, assignment)}
                                className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-white/80 hover:bg-white text-foreground transition-opacity"
                              >
                                <Copy className="w-2.5 h-2.5" />
                              </button>
                              <span className="text-[10px] font-mono text-muted flex items-center gap-0.5 opacity-70 group-hover:opacity-100 shrink-0">
                                <Clock className="w-2.5 h-2.5" />
                                {TIME_SLOTS[slot.id]?.shortLabel}
                              </span>
                            </div>
                          </div>

                          {/* Middle Row: Faculty Initials (if assigned) + Room No */}
                          <div className="my-auto flex items-center justify-between gap-1 font-mono text-[11px] font-bold text-foreground min-w-0">
                            {facultyInitials && (
                              <div className="flex items-center gap-1 text-primary truncate">
                                <User className="w-3 h-3 shrink-0 opacity-80" />
                                <span className="truncate">{facultyInitials}</span>
                              </div>
                            )}

                            {venueDisplay && (
                              <div className="flex items-center gap-0.5 text-muted-foreground truncate text-[10px]">
                                <MapPin className="w-2.5 h-2.5 shrink-0 text-muted" />
                                <span className="truncate font-semibold">{venueDisplay}</span>
                              </div>
                            )}
                          </div>

                          {/* Bottom Row: Full Subject Code & Class info */}
                          <div className="flex items-center justify-between text-[9px] text-muted font-mono border-t border-border/60 pt-0.5 min-w-0">
                            <span className="truncate">{assignedSubject?.code || (assignedFaculty ? 'FACULTY SLOT' : 'SESSION')}</span>
                            {selectedTargetType !== 'class' && (sharedClassLabel || attendingClass) && (
                              <span className="text-primary font-bold truncate max-w-[75px]">
                                {sharedClassLabel || attendingClass?.name.split(' ')[0]}
                              </span>
                            )}
                          </div>
                        </motion.div>
                      </div>
                    );
                  }

                  // Empty Slot
                  const isLabTarget = selectedTargetType === 'lab';
                  return (
                    <div
                      key={`${day}-${slot.id}`}
                      className="p-1.5 border-r border-border last:border-r-0 col-span-1 min-w-0 overflow-hidden"
                    >
                      <div className="relative w-full h-[84px] min-h-[84px] max-h-[84px]">
                        <button
                          onClick={() => openSlotEditor(day, slot.id, isLabTarget ? 2 : 1)}
                          className="w-full h-full rounded-xl border border-dashed border-border hover:border-accent hover:bg-accent-light/30 transition-all flex flex-col items-center justify-center text-muted hover:text-primary gap-1 group slot-dashed-pattern min-w-0"
                        >
                          <div className="w-5 h-5 rounded-full bg-surface border border-border group-hover:border-accent group-hover:bg-primary group-hover:text-white flex items-center justify-center shadow-xs transition-colors">
                            <Plus className="w-3 h-3" />
                          </div>
                          <span className="text-[10px] font-medium opacity-60 group-hover:opacity-100 truncate max-w-[90%]">
                            {isLabTarget ? '+ 2h Lab' : '+ Add Slot'}
                          </span>
                        </button>
                        {copiedSlot && (
                          <button
                            type="button"
                            onClick={(e) => handlePasteAtSlot(e, day, slot.id)}
                            title={`Paste "${copiedSlot.sourceLabel}" here`}
                            className="absolute top-1 right-1 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[9px] font-bold shadow-xs transition-colors"
                          >
                            <ClipboardPaste className="w-2.5 h-2.5" />
                            Paste
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
    </div>
  );
}
