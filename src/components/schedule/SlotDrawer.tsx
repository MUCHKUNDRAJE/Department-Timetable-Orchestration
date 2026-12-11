'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Clock,
  AlertCircle,
  CheckCircle2,
  Trash2,
  FlaskConical,
  Sparkles,
  Layers,
  Coffee,
  BookOpen,
} from 'lucide-react';
import { useTimetableStore } from '@/lib/store';
import { TIME_SLOTS } from '@/lib/constants';
import { toast } from '@/lib/toast';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  checkAssignmentConflict,
  getFacultyAvailabilityForSlot,
  getRoomAvailabilityForSlot,
  getLabAvailabilityForSlot,
  getClassAvailabilityForSlot,
  calculateFacultyAllocatedHours,
  assignmentIncludesFaculty,
  assignmentIncludesLab,
} from '@/lib/conflict-checker';
import { getFacultyInitials } from '@/lib/utils';
import { LabBatch, MultiSubjectSlotItem } from '@/types/timetable';

type BatchKey = 'A1' | 'A2' | 'A3' | 'A4';
const BATCH_KEYS: BatchKey[] = ['A1', 'A2', 'A3', 'A4'];

interface BatchData {
  facultyId: string;
  subjectId: string;
  labId: string;
}

interface MultiSubjectFormData {
  subjectId: string;
  facultyId: string;
  roomId: string;
}

const MULTI_SUBJECT_COLORS = [
  { badge: 'bg-indigo-600 text-white', border: 'border-indigo-200 hover:border-indigo-400', bg: 'bg-indigo-50/40' },
  { badge: 'bg-violet-600 text-white', border: 'border-violet-200 hover:border-violet-400', bg: 'bg-violet-50/40' },
  { badge: 'bg-sky-600 text-white', border: 'border-sky-200 hover:border-sky-400', bg: 'bg-sky-50/40' },
  { badge: 'bg-emerald-600 text-white', border: 'border-emerald-200 hover:border-emerald-400', bg: 'bg-emerald-50/40' },
];

const BATCH_COLORS: Record<BatchKey, { badge: string; border: string; bg: string; title: string }> = {
  A1: {
    badge: 'bg-indigo-600 text-white',
    border: 'border-indigo-200 hover:border-indigo-400',
    bg: 'bg-indigo-50/40',
    title: 'A1 Batch',
  },
  A2: {
    badge: 'bg-purple-600 text-white',
    border: 'border-purple-200 hover:border-purple-400',
    bg: 'bg-purple-50/40',
    title: 'A2 Batch',
  },
  A3: {
    badge: 'bg-teal-600 text-white',
    border: 'border-teal-200 hover:border-teal-400',
    bg: 'bg-teal-50/40',
    title: 'A3 Batch',
  },
  A4: {
    badge: 'bg-amber-600 text-white',
    border: 'border-amber-200 hover:border-amber-400',
    bg: 'bg-amber-50/40',
    title: 'A4 Batch',
  },
};

export function SlotDrawer() {
  const activeSlotEditor = useTimetableStore((s) => s.activeSlotEditor);
  const closeSlotEditor = useTimetableStore((s) => s.closeSlotEditor);
  const selectedTargetType = useTimetableStore((s) => s.selectedTargetType);
  const selectedTargetId = useTimetableStore((s) => s.selectedTargetId);

  const classes = useTimetableStore((s) => s.classes);
  const labs = useTimetableStore((s) => s.labs);
  const rooms = useTimetableStore((s) => s.rooms);
  const facultyList = useTimetableStore((s) => s.faculty);
  const subjectList = useTimetableStore((s) => s.subjects);
  const assignments = useTimetableStore((s) => s.assignments);

  const addAssignment = useTimetableStore((s) => s.addAssignment);
  const updateAssignment = useTimetableStore((s) => s.updateAssignment);
  const deleteAssignment = useTimetableStore((s) => s.deleteAssignment);

  // Form local state
  const [sessionType, setSessionType] = useState<'lecture' | 'lab' | 'multi_subject' | 'non_faculty' | 'recess'>('lecture');
  const [facultyId, setFacultyId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [duration, setDuration] = useState<1 | 2>(1);
  const [roomId, setRoomId] = useState('');
  const [labId, setLabId] = useState('');
  const [classId, setClassId] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasManuallyPickedSubject, setHasManuallyPickedSubject] = useState(false);
  const [hasManuallyPickedFaculty, setHasManuallyPickedFaculty] = useState(false);

  // 4-Batch state for 2-hour lab sessions (A1, A2, A3, A4) - strictly labs only
  const [batches, setBatches] = useState<Record<BatchKey, BatchData>>({
    A1: { facultyId: '', subjectId: '', labId: '' },
    A2: { facultyId: '', subjectId: '', labId: '' },
    A3: { facultyId: '', subjectId: '', labId: '' },
    A4: { facultyId: '', subjectId: '', labId: '' },
  });
  const [sameSubjectForAllBatches, setSameSubjectForAllBatches] = useState(true);

  // Multi-Subject Mode state (1-hour slot, 2 to 4 parallel subjects, subject-based)
  const [multiSubjectCount, setMultiSubjectCount] = useState<2 | 3 | 4>(2);
  const [multiSubjectItems, setMultiSubjectItems] = useState<MultiSubjectFormData[]>([
    { subjectId: '', facultyId: '', roomId: '' },
    { subjectId: '', facultyId: '', roomId: '' },
    { subjectId: '', facultyId: '', roomId: '' },
    { subjectId: '', facultyId: '', roomId: '' },
  ]);

  const isOpen = !!activeSlotEditor?.isOpen;
  const day = activeSlotEditor?.day || 'Mon';
  const startSlot = activeSlotEditor?.startSlot ?? 0;
  const assignmentId = activeSlotEditor?.assignmentId;

  // Initialize or prefill form when drawer opens
  useEffect(() => {
    if (!isOpen) return;

    setIsSaving(false);
    setSaveError(null);

    if (assignmentId) {
      const existing = assignments.find((a) => a.id === assignmentId);
      if (existing) {
        if (existing.isRecess) {
          setSessionType('recess');
          setDuration(1);
          return;
        }

        if (existing.duration === 2) {
          setSessionType('lab');
        } else if (existing.multiSubjects && existing.multiSubjects.length > 0) {
          setSessionType('multi_subject');
        } else if (!existing.facultyId && existing.subjectId) {
          setSessionType('non_faculty');
        } else {
          setSessionType('lecture');
        }
        const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
        const targetSemester = targetClass?.semester;

        const effectiveSubjectId = existing.subjectId || '';
        const effectiveFacultyId = existing.facultyId || '';

        setHasManuallyPickedSubject(Boolean(existing.subjectId));
        setHasManuallyPickedFaculty(Boolean(existing.facultyId));

        const freeRoom = rooms.find((r) => {
          return !assignments.some(
            (a) =>
              a.id !== assignmentId &&
              a.day === day &&
              ((a.targetType === 'room' && a.targetId === r.id) || a.roomId === r.id) &&
              Math.max(startSlot, a.startSlot) < Math.min(startSlot + (existing.duration || 1), a.startSlot + a.duration)
          );
        });

        setFacultyId(effectiveFacultyId);
        setSubjectId(effectiveSubjectId);
        setDuration(existing.duration || 1);
        setRoomId(existing.roomId || freeRoom?.id || rooms[0]?.id || '');
        setLabId(existing.labId || labs[0]?.id || '');
        setClassId(existing.classId || classes[0]?.id || '');

        if (existing.labBatches && existing.labBatches.length > 0) {
          const loadedBatches: Record<BatchKey, BatchData> = {
            A1: { facultyId: '', subjectId: '', labId: '' },
            A2: { facultyId: '', subjectId: '', labId: '' },
            A3: { facultyId: '', subjectId: '', labId: '' },
            A4: { facultyId: '', subjectId: '', labId: '' },
          };
          existing.labBatches.forEach((b) => {
            if (b.id in loadedBatches) {
              loadedBatches[b.id as BatchKey] = {
                facultyId: b.facultyId || '',
                subjectId: b.subjectId || effectiveSubjectId,
                labId: b.labId || labs[0]?.id || '',
              };
            }
          });
          setBatches(loadedBatches);

          const subjectsInBatches = Object.values(loadedBatches)
            .map((b) => b.subjectId)
            .filter(Boolean);
          const allSame =
            subjectsInBatches.length > 0 &&
            subjectsInBatches.every((s) => s === subjectsInBatches[0]);
          setSameSubjectForAllBatches(allSame);
        } else {
          setBatches({
            A1: {
              facultyId: effectiveFacultyId,
              subjectId: effectiveSubjectId,
              labId: existing.labId || labs[0]?.id || '',
            },
            A2: { facultyId: '', subjectId: effectiveSubjectId, labId: labs[1]?.id || labs[0]?.id || '' },
            A3: { facultyId: '', subjectId: effectiveSubjectId, labId: labs[2]?.id || labs[0]?.id || '' },
            A4: { facultyId: '', subjectId: effectiveSubjectId, labId: labs[3]?.id || labs[0]?.id || '' },
          });
          setSameSubjectForAllBatches(true);
        }

        if (existing.multiSubjects && existing.multiSubjects.length > 0) {
          const loadedCount = Math.min(4, Math.max(2, existing.multiSubjects.length)) as 2 | 3 | 4;
          setMultiSubjectCount(loadedCount);
          const padded: MultiSubjectFormData[] = [0, 1, 2, 3].map((idx) => {
            const item = existing.multiSubjects?.[idx];
            return {
              subjectId: item?.subjectId || '',
              facultyId: item?.facultyId || '',
              roomId: item?.roomId || '',
            };
          });
          setMultiSubjectItems(padded);
        } else {
          setMultiSubjectCount(2);
          setMultiSubjectItems([
            { subjectId: effectiveSubjectId, facultyId: effectiveFacultyId, roomId: existing.roomId || '' },
            { subjectId: '', facultyId: '', roomId: '' },
            { subjectId: '', facultyId: '', roomId: '' },
            { subjectId: '', facultyId: '', roomId: '' },
          ]);
        }
        return;
      }
    }

    // Default initializations for new slot
    const defaultDur: 1 | 2 = activeSlotEditor?.duration || (selectedTargetType === 'lab' ? 2 : 1);
    setSessionType(defaultDur === 2 ? 'lab' : 'lecture');
    setDuration(defaultDur);

    const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
    const targetSemester = targetClass?.semester;

    // 1. Available Room for 1-Hour Lecture
    const freeRoom = rooms.find((r) => {
      return !assignments.some(
        (a) =>
          a.day === day &&
          ((a.targetType === 'room' && a.targetId === r.id) || a.roomId === r.id) &&
          ((startSlot >= a.startSlot && startSlot < a.startSlot + defaultDur) ||
            (startSlot + defaultDur > a.startSlot && startSlot + defaultDur <= a.startSlot + a.duration))
      );
    });
    const defRoomId = freeRoom?.id || rooms[0]?.id || '';
    setRoomId(defRoomId);

    // 2. Available Labs (checking target, labId, and all 4-batch labBatches)
    const freeLabs = labs.filter((l) => {
      return !assignments.some(
        (a) =>
          a.id !== assignmentId &&
          a.day === day &&
          assignmentIncludesLab(a, l.id) &&
          Math.max(startSlot, a.startSlot) < Math.min(startSlot + defaultDur, a.startSlot + a.duration)
      );
    });
    const defLabId = freeLabs[0]?.id || labs[0]?.id || '';
    setLabId(defLabId);

    // 3. Available Class (for lab/room target scheduling)
    const freeClass = classes.find((c) => {
      return !assignments.some(
        (a) =>
          a.day === day &&
          ((a.targetType === 'class' && a.targetId === c.id) || a.classId === c.id) &&
          ((startSlot >= a.startSlot && startSlot < a.startSlot + defaultDur) ||
            (startSlot + defaultDur > a.startSlot && startSlot + defaultDur <= a.startSlot + a.duration))
      );
    });
    setClassId(freeClass?.id || classes[0]?.id || '');

    // 4. Smart Lecture Subject & Faculty Pre-population (Subject First)
    const lectureSubjects = subjectList.filter(
      (s) => s.type === 'lecture' && (targetSemester ? s.semester === targetSemester : true)
    );
    const applicableLectureSubjects =
      lectureSubjects.length > 0 ? lectureSubjects : subjectList.filter((s) => s.type === 'lecture');
    const finalLectureSubjects = applicableLectureSubjects.length > 0 ? applicableLectureSubjects : subjectList;

    const matchingSubj = finalLectureSubjects[0] || subjectList[0];
    const matchingSubjRequiresFaculty = matchingSubj ? matchingSubj.requiresFaculty !== false : true;

    const availableFaculties1hr = facultyList.filter((f) => {
      const allocated = calculateFacultyAllocatedHours(f.id, assignments, assignmentId);
      if (allocated + 1 > f.maxWeeklyHours) return false;
      return !assignments.some(
        (a) =>
          a.id !== assignmentId &&
          a.day === day &&
          assignmentIncludesFaculty(a, f.id) &&
          Math.max(startSlot, a.startSlot) < Math.min(startSlot + 1, a.startSlot + a.duration)
      );
    });

    const subjectFaculties = availableFaculties1hr.filter((f) =>
      f.subjectIds?.includes(matchingSubj?.id)
    );
    const fallbackSubjectFaculties = facultyList.filter((f) =>
      f.subjectIds?.includes(matchingSubj?.id)
    );
    const matchingFac =
      subjectFaculties[0] ||
      fallbackSubjectFaculties[0] ||
      availableFaculties1hr[0] ||
      facultyList[0];

    setHasManuallyPickedSubject(false);
    setHasManuallyPickedFaculty(false);
    setSubjectId(matchingSubj?.id || '');
    setFacultyId(matchingSubjRequiresFaculty ? (matchingFac?.id || '') : '');

    // 5. Smart 4-Batch Lab Pre-population (Same subject across batches by default, faculty optional)
    const labSubjects = subjectList.filter(
      (s) => s.type === 'lab' && (targetSemester ? s.semester === targetSemester : true)
    );
    const applicableLabSubjects =
      labSubjects.length > 0 ? labSubjects : subjectList.filter((s) => s.type === 'lab');
    const finalLabSubjects = applicableLabSubjects.length > 0 ? applicableLabSubjects : subjectList;
    const defaultLabSubj = finalLabSubjects[0] || subjectList[0];

    const availableFaculties2hr = facultyList.filter((f) => {
      const allocated = calculateFacultyAllocatedHours(f.id, assignments, assignmentId);
      if (allocated + 2 > f.maxWeeklyHours) return false;
      return !assignments.some(
        (a) =>
          a.id !== assignmentId &&
          a.day === day &&
          assignmentIncludesFaculty(a, f.id) &&
          Math.max(startSlot, a.startSlot) < Math.min(startSlot + 2, a.startSlot + a.duration)
      );
    });

    const mappedFaculties = availableFaculties2hr.filter((f) =>
      defaultLabSubj?.id ? f.subjectIds?.includes(defaultLabSubj.id) : true
    );
    const orderedFreeFaculties2hr = [
      ...mappedFaculties,
      ...availableFaculties2hr.filter((f) => !mappedFaculties.some((m) => m.id === f.id)),
    ];

    const populatedBatches: Record<BatchKey, BatchData> = {
      A1: { facultyId: '', subjectId: '', labId: '' },
      A2: { facultyId: '', subjectId: '', labId: '' },
      A3: { facultyId: '', subjectId: '', labId: '' },
      A4: { facultyId: '', subjectId: '', labId: '' },
    };

    // Smart paired-lab pre-population: if fewer than 4 free labs, pair A1/A2 and A3/A4 safely
    const pairLabsForBatches = (): (typeof freeLabs[0] | undefined)[] => {
      if (freeLabs.length >= 4) return [freeLabs[0], freeLabs[1], freeLabs[2], freeLabs[3]];
      if (freeLabs.length === 3) return [freeLabs[0], freeLabs[0], freeLabs[1], freeLabs[2]];
      if (freeLabs.length === 2) return [freeLabs[0], freeLabs[0], freeLabs[1], freeLabs[1]];
      if (freeLabs.length === 1) return [freeLabs[0], freeLabs[0], undefined, undefined];
      return [undefined, undefined, undefined, undefined];
    };
    const assignedFreeLabs = pairLabsForBatches();

    BATCH_KEYS.forEach((bKey, idx) => {
      const fac = orderedFreeFaculties2hr[idx];
      const lab = assignedFreeLabs[idx];

      populatedBatches[bKey] = {
        facultyId: fac?.id || '',
        subjectId: defaultLabSubj?.id || '',
        labId: lab?.id || '',
      };
    });

    setBatches(populatedBatches);
    setSameSubjectForAllBatches(true);

    // 6. Smart Multi-Subject Mode pre-population (1-hr, 2-4 parallel subjects)
    const freeRoomsList = rooms.filter((r) => {
      return !assignments.some(
        (a) =>
          a.day === day &&
          ((a.targetType === 'room' && a.targetId === r.id) || a.roomId === r.id || a.multiSubjects?.some((m) => m.roomId === r.id)) &&
          Math.max(startSlot, a.startSlot) < Math.min(startSlot + 1, a.startSlot + a.duration)
      );
    });
    const msSubjectsPool = finalLectureSubjects.length > 0 ? finalLectureSubjects : subjectList;
    const usedMsFacs = new Set<string>();
    const initialMultiItems: MultiSubjectFormData[] = [0, 1, 2, 3].map((idx) => {
      const subj = msSubjectsPool[idx] || msSubjectsPool[0];
      const fac =
        availableFaculties1hr.find((f) => !usedMsFacs.has(f.id) && subj?.id && f.subjectIds?.includes(subj.id)) ||
        availableFaculties1hr.find((f) => !usedMsFacs.has(f.id));
      if (fac) usedMsFacs.add(fac.id);
      const rm = freeRoomsList[idx];
      return {
        subjectId: subj?.id || '',
        facultyId: fac?.id || '',
        roomId: rm?.id || '',
      };
    });
    setMultiSubjectCount(2);
    setMultiSubjectItems(initialMultiItems);
  }, [isOpen, assignmentId, assignments, selectedTargetType, selectedTargetId, rooms, labs, classes, day, startSlot, subjectList, facultyList, activeSlotEditor]);

  // Current Target Name
  const currentTargetName = useMemo(() => {
    if (selectedTargetType === 'class') {
      return classes.find((c) => c.id === selectedTargetId)?.name || 'Class';
    }
    if (selectedTargetType === 'lab') {
      return labs.find((l) => l.id === selectedTargetId)?.name || 'Lab';
    }
    return rooms.find((r) => r.id === selectedTargetId)?.name || 'Room';
  }, [selectedTargetType, selectedTargetId, classes, labs, rooms]);

  // Pre-filter faculty availability with allocated hours & conflicts
  const facultyAvailability = useMemo(() => {
    if (!isOpen) return [];
    return getFacultyAvailabilityForSlot(
      day,
      startSlot,
      duration,
      assignments,
      facultyList,
      assignmentId,
      subjectList,
      classes,
      labs,
      rooms
    );
  }, [isOpen, day, startSlot, duration, assignments, facultyList, assignmentId, subjectList, classes, labs, rooms]);

  // Real-time Room Availability with conflict detection
  const roomAvailability = useMemo(() => {
    if (!isOpen) return [];
    return getRoomAvailabilityForSlot(
      day,
      startSlot,
      duration,
      assignments,
      rooms,
      assignmentId,
      subjectList,
      classes,
      facultyList
    );
  }, [isOpen, day, startSlot, duration, assignments, rooms, assignmentId, subjectList, classes, facultyList]);

  // Real-time Lab Availability with conflict detection
  const labAvailability = useMemo(() => {
    if (!isOpen) return [];
    return getLabAvailabilityForSlot(
      day,
      startSlot,
      duration,
      assignments,
      labs,
      assignmentId,
      subjectList,
      classes,
      facultyList
    );
  }, [isOpen, day, startSlot, duration, assignments, labs, assignmentId, subjectList, classes, facultyList]);

  // Real-time Class Availability with conflict detection
  const classAvailability = useMemo(() => {
    if (!isOpen) return [];
    return getClassAvailabilityForSlot(
      day,
      startSlot,
      duration,
      assignments,
      classes,
      assignmentId,
      subjectList,
      labs,
      rooms
    );
  }, [isOpen, day, startSlot, duration, assignments, classes, assignmentId, subjectList, labs, rooms]);

  // Available subjects for 1-hr lecture mode (all lecture subjects, prioritizing class semester & selected faculty)
  const availableSubjects = useMemo(() => {
    const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
    const targetSemester = targetClass?.semester;

    const filteredByType = subjectList.filter((s) => (duration === 2 ? s.type === 'lab' : s.type === 'lecture'));
    const listToUse = filteredByType.length > 0 ? filteredByType : subjectList;
    const selectedFac = facultyId ? facultyList.find((f) => f.id === facultyId) : undefined;

    return [...listToUse].sort((a, b) => {
      if (selectedFac) {
        const aMapped = selectedFac.subjectIds?.includes(a.id) ? 1 : 0;
        const bMapped = selectedFac.subjectIds?.includes(b.id) ? 1 : 0;
        if (aMapped !== bMapped) return bMapped - aMapped;
      }
      if (targetSemester) {
        if (a.semester === targetSemester && b.semester !== targetSemester) return -1;
        if (b.semester === targetSemester && a.semester !== targetSemester) return 1;
      }
      return a.name.localeCompare(b.name);
    });
  }, [subjectList, duration, selectedTargetType, selectedTargetId, classes, facultyId, facultyList]);

  // Display ALL faculties alongside subjects (mapped faculties sorted first, never hiding unmapped faculties)
  const availableFaculties = useMemo(() => {
    if (!subjectId) return facultyAvailability;
    return [...facultyAvailability].sort((a, b) => {
      const aMapped = a.faculty.subjectIds?.includes(subjectId) ? 1 : 0;
      const bMapped = b.faculty.subjectIds?.includes(subjectId) ? 1 : 0;
      if (aMapped !== bMapped) return bMapped - aMapped;
      if (a.isAvailable !== b.isAvailable) return a.isAvailable ? -1 : 1;
      return a.faculty.name.localeCompare(b.faculty.name);
    });
  }, [subjectId, facultyAvailability]);

  // Practical/Lab subjects for 4-batch allocation (all lab subjects, semester-prioritized)
  const batchSubjectOptions = useMemo(() => {
    const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
    const targetSemester = targetClass?.semester;

    const labSubjects = subjectList.filter(
      (s) => s.type === 'lab' && (targetSemester ? s.semester === targetSemester : true)
    );
    const applicableLabSubjects =
      labSubjects.length > 0 ? labSubjects : subjectList.filter((s) => s.type === 'lab');
    const finalLabSubjects = applicableLabSubjects.length > 0 ? applicableLabSubjects : subjectList;

    const sorted = [...finalLabSubjects].sort((a, b) => {
      if (targetSemester) {
        if (a.semester === targetSemester && b.semester !== targetSemester) return -1;
        if (b.semester === targetSemester && a.semester !== targetSemester) return 1;
      }
      return a.name.localeCompare(b.name);
    });

    return sorted.map((s) => ({
      value: s.id,
      label: s.name,
      code: s.code,
      badge: `${s.credits ?? 2}Cr`,
      subLabel: `${s.type.toUpperCase()}${s.department ? ` • ${s.department}` : ''}${s.semester ? ` • Sem ${s.semester}` : ''}`,
    }));
  }, [subjectList, selectedTargetType, selectedTargetId, classes]);

  const commonSubjectId =
    batches.A1.subjectId ||
    batches.A2.subjectId ||
    batches.A3.subjectId ||
    batches.A4.subjectId ||
    '';

  const handleCommonSubjectChange = (newSubjectId: string) => {
    setBatches((prev) => ({
      A1: { ...prev.A1, subjectId: newSubjectId },
      A2: { ...prev.A2, subjectId: newSubjectId },
      A3: { ...prev.A3, subjectId: newSubjectId },
      A4: { ...prev.A4, subjectId: newSubjectId },
    }));
  };

  const handleBatchSubjectChange = (batchKey: BatchKey, newSubjectId: string) => {
    if (sameSubjectForAllBatches) {
      handleCommonSubjectChange(newSubjectId);
    } else {
      updateBatchField(batchKey, 'subjectId', newSubjectId);
    }
  };

  const handleToggleSameSubject = (checked: boolean) => {
    setSameSubjectForAllBatches(checked);
    if (checked) {
      const subjToSync =
        batches.A1.subjectId ||
        batches.A2.subjectId ||
        batches.A3.subjectId ||
        batches.A4.subjectId;
      if (subjToSync) {
        handleCommonSubjectChange(subjToSync);
      }
    }
  };

  const handleApplyA1SubjectToAll = () => {
    const subj = batches.A1.subjectId;
    if (!subj) {
      toast.error('No Subject Selected', 'Please select a subject in Batch A1 first.');
      return;
    }
    handleCommonSubjectChange(subj);
    toast.success('Subject Copied', 'Batch A1 subject applied to all batches.');
  };

  // Helper to get faculty options for a batch (faculty is optional, so None/Unassigned is provided)
  const getBatchFacultyOptions = (batchSubjectId: string) => {
    const noneOption = {
      value: '',
      label: 'None / Unassigned',
      code: '—',
      subLabel: 'No faculty assigned (Optional)',
      isAvailable: true,
    };

    const facOptions = facultyAvailability.map(
      ({ faculty, isAvailable, allocatedHours, maxHours, conflictReason, conflictDetail }) => {
        const isMapped = batchSubjectId ? Boolean(faculty.subjectIds?.includes(batchSubjectId)) : true;
        return {
          value: faculty.id,
          label: faculty.name,
          code: faculty.nickname || getFacultyInitials(faculty),
          subLabel: `${faculty.designation}${isMapped ? ' • Mapped' : ''}`,
          isAvailable,
          disabled: !isAvailable,
          disabledReason: conflictReason,
          disabledDetail: conflictDetail,
          badge: `${allocatedHours}/${maxHours}h`,
          isMapped,
        };
      }
    );

    if (batchSubjectId) {
      facOptions.sort((a, b) => {
        if (a.isMapped && !b.isMapped) return -1;
        if (!a.isMapped && b.isMapped) return 1;
        return 0;
      });
    }

    return [noneOption, ...facOptions];
  };

  const updateBatchField = (batchKey: BatchKey, field: keyof BatchData, value: string) => {
    setBatches((prev) => ({
      ...prev,
      [batchKey]: {
        ...prev[batchKey],
        [field]: value,
      },
    }));
  };

  const updateMultiSubjectField = (
    idx: number,
    field: keyof MultiSubjectFormData,
    value: string
  ) => {
    setMultiSubjectItems((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const getMultiSubjectFacultyOptions = (entrySubjectId: string) => {
    const noneOption = {
      value: '',
      label: 'None (Optional)',
      code: '—',
      subLabel: 'Schedule without faculty',
      isAvailable: true,
    };

    const facOptions = facultyAvailability.map(
      ({ faculty, isAvailable, allocatedHours, maxHours, conflictReason, conflictDetail }) => {
        const isMapped = entrySubjectId ? Boolean(faculty.subjectIds?.includes(entrySubjectId)) : false;
        return {
          value: faculty.id,
          label: faculty.name,
          code: faculty.nickname || getFacultyInitials(faculty),
          subLabel: `${faculty.designation}${isMapped ? ' • Mapped' : ''}`,
          isAvailable,
          disabled: !isAvailable,
          disabledReason: conflictReason,
          disabledDetail: conflictDetail,
          badge: `${allocatedHours}/${maxHours}h`,
          isMapped,
        };
      }
    );

    if (entrySubjectId) {
      facOptions.sort((a, b) => {
        if (a.isMapped && !b.isMapped) return -1;
        if (!a.isMapped && b.isMapped) return 1;
        return 0;
      });
    }

    return [noneOption, ...facOptions];
  };

  const multiSubjectRoomOptions = useMemo(() => {
    return [
      {
        value: '',
        label: 'No Room / Unassigned',
        code: '—',
        subLabel: 'Optional classroom',
        isAvailable: true,
      },
      ...roomAvailability.map(({ room, isAvailable, conflictReason, conflictDetail }) => ({
        value: room.id,
        label: room.name,
        code: room.building || 'Room',
        subLabel: `${room.capacity} seats capacity`,
        isAvailable,
        disabled: !isAvailable,
        disabledReason: conflictReason,
        disabledDetail: conflictDetail,
        badge: `${room.capacity} Seats`,
      })),
    ];
  }, [roomAvailability]);

  // Allocate by Subject (supports non-faculty subjects & preserves user's manual faculty choice)
  const handleSubjectChange = (newSubjectId: string) => {
    setSubjectId(newSubjectId);
    setHasManuallyPickedSubject(Boolean(newSubjectId));

    const subj = subjectList.find((s) => s.id === newSubjectId);
    if (subj?.requiresFaculty === false) {
      if (!hasManuallyPickedFaculty) {
        setFacultyId('');
      }
    } else if (newSubjectId && !hasManuallyPickedFaculty) {
      const mappedFacs = facultyAvailability.filter((fa) => fa.faculty.subjectIds?.includes(newSubjectId));
      const currentFacValid = mappedFacs.some((fa) => fa.faculty.id === facultyId);
      if (!currentFacValid && mappedFacs.length > 0) {
        const availableFac = mappedFacs.find((fa) => fa.isAvailable) || mappedFacs[0];
        setFacultyId(availableFac.faculty.id);
      }
    }

    if (subj?.type === 'lab') {
      setDuration(2);
    } else if (selectedTargetType !== 'lab') {
      setDuration(1);
      if (selectedTargetType === 'class') {
        const availableRoom = roomAvailability.find((r) => r.isAvailable)?.room;
        if (availableRoom) {
          setRoomId(availableRoom.id);
        } else if (!roomId && rooms.length > 0) {
          setRoomId(rooms[0].id);
        }
      }
    }
  };

  // Allocate by Faculty (shows all subjects, optionally auto-suggests mapped subject if user hasn't picked one)
  const handleFacultyChange = (newFacultyId: string) => {
    setFacultyId(newFacultyId);
    setHasManuallyPickedFaculty(Boolean(newFacultyId));

    if (newFacultyId && !hasManuallyPickedSubject) {
      const selectedFac = facultyList.find((f) => f.id === newFacultyId);
      if (selectedFac?.subjectIds?.length) {
        const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
        const targetSemester = targetClass?.semester;
        const mappedLecture =
          subjectList.find(
            (s) =>
              s.type === 'lecture' &&
              selectedFac.subjectIds.includes(s.id) &&
              (targetSemester ? s.semester === targetSemester : true)
          ) ||
          subjectList.find((s) => s.type === 'lecture' && selectedFac.subjectIds.includes(s.id));

        if (mappedLecture) {
          setSubjectId(mappedLecture.id);
        }
      }
    }
  };

  // Memoized options for SearchableSelect (ALL faculties & ALL subjects)
  const selectedSubject = useMemo(
    () => subjectList.find((s) => s.id === subjectId),
    [subjectList, subjectId]
  );
  const selectedSubjectRequiresFaculty = selectedSubject ? selectedSubject.requiresFaculty !== false : true;

  const facultyOptions = useMemo(() => {
    const mappedOptions = availableFaculties.map(({ faculty, isAvailable, allocatedHours, maxHours, conflictReason, conflictDetail }) => {
      const isMapped = subjectId ? Boolean(faculty.subjectIds?.includes(subjectId)) : false;
      return {
        value: faculty.id,
        label: faculty.name,
        code: faculty.nickname || getFacultyInitials(faculty),
        subLabel: `${faculty.designation}${isMapped ? ' • Mapped' : ''}`,
        isAvailable,
        disabled: !isAvailable,
        disabledReason: conflictReason,
        disabledDetail: conflictDetail,
        badge: `${allocatedHours}/${maxHours}h`,
      };
    });

    if (!selectedSubjectRequiresFaculty || !subjectId) {
      return [
        {
          value: '',
          label: 'None (Optional)',
          code: '—',
          subLabel: 'Schedule without faculty',
          isAvailable: true,
        },
        ...mappedOptions,
      ];
    }

    return mappedOptions;
  }, [availableFaculties, subjectId, selectedSubjectRequiresFaculty]);

  const subjectOptions = useMemo(() => {
    const selectedFac = facultyId ? facultyList.find((f) => f.id === facultyId) : undefined;
    const mappedSubjects = availableSubjects.map((s) => {
      const isMapped = selectedFac ? Boolean(selectedFac.subjectIds?.includes(s.id)) : false;
      const facTag = isMapped ? ' • Assigned' : '';
      return {
        value: s.id,
        label: s.name,
        code: s.code,
        badge: `${s.credits ?? 3}Cr`,
        subLabel: `${s.type.toUpperCase()}${s.department ? ` • ${s.department}` : ''}${s.semester ? ` • Sem ${s.semester}` : ''}${facTag}`,
      };
    });

    if (facultyId) {
      return [
        {
          value: '',
          label: 'None / Faculty-Only Slot',
          code: '—',
          subLabel: 'Allocate time directly by faculty without a subject',
        },
        ...mappedSubjects,
      ];
    }

    return mappedSubjects;
  }, [availableSubjects, facultyId, facultyList]);

  const roomOptions = useMemo(() => {
    return roomAvailability.map(({ room, isAvailable, conflictReason, conflictDetail }) => ({
      value: room.id,
      label: room.name,
      code: room.building || 'Room',
      subLabel: `${room.capacity} seats capacity`,
      isAvailable,
      disabled: !isAvailable,
      disabledReason: conflictReason,
      disabledDetail: conflictDetail,
      badge: `${room.capacity} Seats`,
    }));
  }, [roomAvailability]);

  const classOptions = useMemo(() => {
    return classAvailability.map(({ collegeClass: c, isAvailable, conflictReason, conflictDetail }) => ({
      value: c.id,
      label: c.name,
      code: `Sec ${c.section}`,
      subLabel: `${c.department} • Sem ${c.semester}`,
      isAvailable,
      disabled: !isAvailable,
      disabledReason: conflictReason,
      disabledDetail: conflictDetail,
      badge: `Sem ${c.semester}`,
    }));
  }, [classAvailability]);

  const labOptions = useMemo(() => {
    return labAvailability.map(({ lab, isAvailable, conflictReason }) => ({
      value: lab.id,
      label: lab.name,
      code: lab.location || 'Lab',
      subLabel: `${lab.capacity} workstations`,
      isAvailable,
      disabled: !isAvailable,
      disabledReason: conflictReason,
      badge: `${lab.capacity} Workstations`,
    }));
  }, [labAvailability]);

  // Run Conflict Check for 1-hr lecture / non-faculty subject mode
  const conflictResult = useMemo(() => {
    if (duration === 2 || sessionType === 'recess' || sessionType === 'multi_subject') {
      return {
        hasConflict: false,
        canBook: true,
        errors: [],
        warnings: [],
        facultyAllocatedHours: 0,
        facultyMaxHours: 20,
      };
    }

    const effectiveFacultyId = sessionType === 'non_faculty' ? '' : facultyId;
    const hasValidAssociation =
      sessionType === 'non_faculty'
        ? !!subjectId
        : (!!subjectId && !!effectiveFacultyId) || (!!effectiveFacultyId && !subjectId);

    if (!hasValidAssociation) {
      return {
        hasConflict: false,
        canBook: false,
        errors: [],
        warnings: [],
        facultyAllocatedHours: 0,
        facultyMaxHours: 20,
      };
    }

    return checkAssignmentConflict({
      assignments,
      facultyList,
      classList: classes,
      labList: labs,
      roomList: rooms,
      subjectList,
      assignmentToValidate: {
        id: assignmentId,
        day,
        startSlot,
        duration,
        targetType: selectedTargetType,
        targetId: selectedTargetId,
        facultyId: effectiveFacultyId,
        subjectId,
        roomId: selectedTargetType === 'class' ? roomId : undefined,
        labId: undefined,
        classId: selectedTargetType !== 'class' ? classId : undefined,
      },
    });
  }, [
    sessionType,
    duration,
    facultyId,
    subjectId,
    assignmentId,
    day,
    startSlot,
    selectedTargetType,
    selectedTargetId,
    roomId,
    labId,
    classId,
    assignments,
    facultyList,
    classes,
    labs,
    rooms,
    subjectList,
  ]);

  // Validation and intra-batch + cross-slot conflict detection for 4-batch 2-hr lab mode
  const batchValidation = useMemo(() => {
    if (duration !== 2) {
      return { isValid: true, errors: [] as string[], warnings: [] as string[] };
    }

    const errors: string[] = [];
    const warnings: string[] = [];

    // 1. Boundary check: 2-hour lab cannot start at slot 7 (4-5 PM)
    if (startSlot >= 7) {
      errors.push('A 2-hour Lab cannot be scheduled in the last slot (4:00 PM - 5:00 PM) as it extends beyond institutional working hours.');
    }

    // 2. Subject is mandatory for all batches (batches can share the same subject)
    BATCH_KEYS.forEach((bKey) => {
      if (!batches[bKey].subjectId) {
        errors.push(`${bKey} batch requires a Subject to be selected.`);
      }
    });

    // 3. Check for duplicate faculty assignment across batches in this 2hr slot (faculty is optional)
    const facultyBatchMap: Record<string, BatchKey[]> = {};
    BATCH_KEYS.forEach((bKey) => {
      const fId = batches[bKey].facultyId;
      if (fId) {
        if (!facultyBatchMap[fId]) facultyBatchMap[fId] = [];
        facultyBatchMap[fId].push(bKey);
      }
    });

    Object.entries(facultyBatchMap).forEach(([fId, assignedBatchKeys]) => {
      if (assignedBatchKeys.length > 1) {
        const facName = facultyList.find((f) => f.id === fId)?.name || 'Faculty';
        errors.push(`${facName} is assigned to multiple batches (${assignedBatchKeys.join(', ')}) simultaneously.`);
      }
    });

    // 4. Check each batch faculty against existing overlapping slots & weekly hour limits
    BATCH_KEYS.forEach((bKey) => {
      const fId = batches[bKey].facultyId;
      if (!fId) return;
      const facAvail = facultyAvailability.find((fa) => fa.faculty.id === fId);
      if (facAvail && !facAvail.isAvailable) {
        const reason = facAvail.conflictDetail
          ? `${facAvail.conflictReason} (${facAvail.conflictDetail})`
          : facAvail.conflictReason;
        errors.push(`Batch ${bKey}: ${facAvail.faculty.name} is unavailable — ${reason}.`);
      }
    });

    // 5. Check for lab conflicts across non-paired batches (A1 & A2 can share; A3 & A4 can share)
    const labPair1Map: Record<string, BatchKey[]> = {};
    const labPair2Map: Record<string, BatchKey[]> = {};
    (['A1', 'A2'] as BatchKey[]).forEach((bKey) => {
      const lId = batches[bKey].labId;
      if (lId) {
        if (!labPair1Map[lId]) labPair1Map[lId] = [];
        labPair1Map[lId].push(bKey);
      }
    });
    (['A3', 'A4'] as BatchKey[]).forEach((bKey) => {
      const lId = batches[bKey].labId;
      if (lId) {
        if (!labPair2Map[lId]) labPair2Map[lId] = [];
        labPair2Map[lId].push(bKey);
      }
    });

    const allAssignedLabIds = Array.from(
      new Set([...Object.keys(labPair1Map), ...Object.keys(labPair2Map)])
    );
    allAssignedLabIds.forEach((lId) => {
      const pair1Batches = labPair1Map[lId] || [];
      const pair2Batches = labPair2Map[lId] || [];
      if (pair1Batches.length > 0 && pair2Batches.length > 0) {
        const labObj = labs.find((l) => l.id === lId);
        const lName = labObj?.name || 'Lab';
        errors.push(
          `${lName} cannot be shared between ${pair1Batches.join(', ')} and ${pair2Batches.join(', ')}. Only paired batches (A1 & A2, or A3 & A4) can share a lab.`
        );
      }
    });

    // 6. Check each batch lab against existing overlapping slots
    BATCH_KEYS.forEach((bKey) => {
      const lId = batches[bKey].labId;
      if (!lId) return;
      const lAvail = labAvailability.find((la) => la.lab.id === lId);
      if (lAvail && !lAvail.isAvailable) {
        const reason = lAvail.conflictDetail
          ? `${lAvail.conflictReason} (${lAvail.conflictDetail})`
          : lAvail.conflictReason;
        errors.push(`Batch ${bKey}: ${lAvail.lab.name} is already reserved — ${reason}.`);
      }
    });

    const allBatchesHaveSubject = BATCH_KEYS.every((bKey) => Boolean(batches[bKey].subjectId));
    const isCanBook = errors.length === 0 && allBatchesHaveSubject;
    return { isValid: isCanBook, errors, warnings };
  }, [duration, startSlot, batches, facultyList, labs, facultyAvailability, labAvailability]);

  // Validation for Multi-Subject Mode (1-hour slot, 2-4 parallel subjects, subject-based)
  const multiSubjectValidation = useMemo(() => {
    if (sessionType !== 'multi_subject') {
      return { isValid: true, errors: [] as string[] };
    }

    const errors: string[] = [];
    const activeItems = multiSubjectItems.slice(0, multiSubjectCount);

    activeItems.forEach((item, idx) => {
      if (!item.subjectId) {
        errors.push(`Subject ${idx + 1} requires a Subject to be selected.`);
      }
    });

    // Duplicate faculty across parallel subjects in this 1-hr slot
    const facMap: Record<string, number[]> = {};
    activeItems.forEach((item, idx) => {
      if (item.facultyId) {
        if (!facMap[item.facultyId]) facMap[item.facultyId] = [];
        facMap[item.facultyId].push(idx + 1);
      }
    });
    Object.entries(facMap).forEach(([fId, slots]) => {
      if (slots.length > 1) {
        const facName = facultyList.find((f) => f.id === fId)?.name || 'Faculty';
        errors.push(`${facName} is assigned to multiple subjects (Subject ${slots.join(', ')}) simultaneously.`);
      }
    });

    // Cross-slot faculty double-booking & weekly hours
    activeItems.forEach((item, idx) => {
      if (!item.facultyId) return;
      const facAvail = facultyAvailability.find((fa) => fa.faculty.id === item.facultyId);
      if (facAvail && !facAvail.isAvailable) {
        const reason = facAvail.conflictDetail
          ? `${facAvail.conflictReason} (${facAvail.conflictDetail})`
          : facAvail.conflictReason;
        errors.push(`Subject ${idx + 1}: ${facAvail.faculty.name} is unavailable — ${reason}.`);
      }
    });

    // Duplicate room across parallel subjects in this 1-hr slot
    const roomMap: Record<string, number[]> = {};
    activeItems.forEach((item, idx) => {
      if (item.roomId) {
        if (!roomMap[item.roomId]) roomMap[item.roomId] = [];
        roomMap[item.roomId].push(idx + 1);
      }
    });
    Object.entries(roomMap).forEach(([rId, slots]) => {
      if (slots.length > 1) {
        const roomName = rooms.find((r) => r.id === rId)?.name || 'Room';
        errors.push(`${roomName} is assigned to multiple subjects (Subject ${slots.join(', ')}) simultaneously.`);
      }
    });

    // Cross-slot room collision
    activeItems.forEach((item, idx) => {
      if (!item.roomId) return;
      const rAvail = roomAvailability.find((ra) => ra.room.id === item.roomId);
      if (rAvail && !rAvail.isAvailable) {
        const reason = rAvail.conflictDetail
          ? `${rAvail.conflictReason} (${rAvail.conflictDetail})`
          : rAvail.conflictReason;
        errors.push(`Subject ${idx + 1}: ${rAvail.room.name} is already occupied — ${reason}.`);
      }
    });

    const allHaveSubject = activeItems.every((item) => Boolean(item.subjectId));
    return { isValid: errors.length === 0 && allHaveSubject, errors };
  }, [sessionType, multiSubjectItems, multiSubjectCount, facultyList, rooms, facultyAvailability, roomAvailability]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);

    try {
      if (sessionType === 'recess') {
        const payload = {
          day,
          startSlot,
          duration: 1 as const,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId: '',
          subjectId: '',
          roomId: undefined,
          classId: undefined,
          labBatches: undefined,
          isRecess: true,
        };

        if (assignmentId) {
          await updateAssignment(assignmentId, payload);
        } else {
          await addAssignment(payload);
        }

        toast.success(
          assignmentId ? 'Recess Updated' : 'Recess Scheduled',
          `${day} • Slot ${startSlot + 1} marked as Recess.`
        );
        setIsSaving(false);
        closeSlotEditor();
        return;
      }

      if (sessionType === 'non_faculty') {
        if (!conflictResult.canBook) return;

        const payload = {
          day,
          startSlot,
          duration: 1 as const,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId: '',
          subjectId,
          roomId: selectedTargetType === 'class' ? roomId : undefined,
          classId: selectedTargetType !== 'class' ? classId : undefined,
          labBatches: undefined,
          isRecess: false,
        };

        if (assignmentId) {
          await updateAssignment(assignmentId, payload);
        } else {
          await addAssignment(payload);
        }

        toast.success(
          assignmentId ? 'Non-Faculty Subject Updated' : 'Non-Faculty Subject Scheduled',
          `${day} • Slot ${startSlot + 1} scheduled without faculty allocation.`
        );
        setIsSaving(false);
        closeSlotEditor();
        return;
      }

      if (sessionType === 'multi_subject') {
        if (!multiSubjectValidation.isValid) return;

        const multiSubjects: MultiSubjectSlotItem[] = multiSubjectItems
          .slice(0, multiSubjectCount)
          .map((item) => ({
            subjectId: item.subjectId,
            facultyId: item.facultyId || '',
            roomId: selectedTargetType === 'class' ? (item.roomId || undefined) : undefined,
          }));

        const primaryFacultyId = multiSubjects.find((m) => m.facultyId)?.facultyId || '';
        const primarySubjectId = multiSubjects[0]?.subjectId || '';
        const primaryRoomId = selectedTargetType === 'class'
          ? (multiSubjects.find((m) => m.roomId)?.roomId || undefined)
          : undefined;

        const payload = {
          day,
          startSlot,
          duration: 1 as const,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId: primaryFacultyId,
          subjectId: primarySubjectId,
          roomId: primaryRoomId,
          classId: selectedTargetType !== 'class' ? classId : undefined,
          labBatches: undefined,
          multiSubjects,
          isRecess: false,
        };

        if (assignmentId) {
          await updateAssignment(assignmentId, payload);
        } else {
          await addAssignment(payload);
        }

        toast.success(
          assignmentId ? 'Multi-Subject Slot Updated' : 'Multi-Subject Slot Scheduled',
          `${day} • Slot ${startSlot + 1} (${multiSubjectCount} subjects) assigned successfully.`
        );
        setIsSaving(false);
        closeSlotEditor();
        return;
      }

      if (duration === 1) {
        if (!conflictResult.canBook) return;

        const payload = {
          day,
          startSlot,
          duration: 1 as const,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId,
          subjectId,
          roomId: selectedTargetType === 'class' ? roomId : undefined,
          classId: selectedTargetType !== 'class' ? classId : undefined,
          labBatches: undefined,
          isRecess: false,
        };

        if (assignmentId) {
          await updateAssignment(assignmentId, payload);
        } else {
          await addAssignment(payload);
        }
      } else {
        // 2-hour 4-batch lab allocation (labs only, no lecture rooms)
        if (!batchValidation.isValid) return;

        const labBatches: LabBatch[] = BATCH_KEYS.map((bKey) => ({
          id: bKey,
          facultyId: batches[bKey].facultyId || '',
          subjectId: batches[bKey].subjectId || batches.A1.subjectId,
          labId: batches[bKey].labId || undefined,
        }));

        const primaryFacultyId = batches.A1.facultyId || batches.A2.facultyId || batches.A3.facultyId || batches.A4.facultyId || '';
        const primarySubjectId = batches.A1.subjectId || subjectList[0]?.id || '';
        const primaryLabId = batches.A1.labId || undefined;

        const payload = {
          day,
          startSlot,
          duration: 2 as const,
          targetType: selectedTargetType,
          targetId: selectedTargetId,
          facultyId: primaryFacultyId,
          subjectId: primarySubjectId,
          roomId: undefined, // Labs have no lecture room
          labId: selectedTargetType === 'class' ? primaryLabId : undefined,
          classId: selectedTargetType !== 'class' ? classId : undefined,
          labBatches,
          isRecess: false,
        };

        if (assignmentId) {
          await updateAssignment(assignmentId, payload);
        } else {
          await addAssignment(payload);
        }
      }

      toast.success(
        assignmentId ? 'Session Updated' : 'Session Scheduled',
        `${day} • Slot ${startSlot + 1} (${duration === 2 ? '2-Hour Lab' : 'Lecture'}) assigned successfully.`
      );
      setIsSaving(false);
      closeSlotEditor();
    } catch (err: any) {
      const msg = err.message || 'Failed to save assignment. Is the backend running?';
      setSaveError(msg);
      toast.error('Schedule Action Failed', msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (assignmentId && confirm('Remove this scheduled session from the timetable?')) {
      setIsSaving(true);
      try {
        await deleteAssignment(assignmentId);
        toast.info('Session Removed', `${day} • Slot ${startSlot + 1} cleared from timetable.`);
        setIsSaving(false);
        closeSlotEditor();
      } catch (err: any) {
        const msg = err.message || 'Failed to delete assignment.';
        setSaveError(msg);
        toast.error('Delete Failed', msg);
        setIsSaving(false);
      }
    }
  };

  const currentSlotObj = TIME_SLOTS[startSlot];
  const endSlotTime = duration === 2 ? TIME_SLOTS[startSlot + 1]?.end || '06:00' : currentSlotObj?.end;

  const isNonFacultyValid = !!subjectId && conflictResult.canBook;

  const isOneHourValid =
    ((!!subjectId && (!selectedSubjectRequiresFaculty || !!facultyId)) || (!!facultyId && !subjectId)) &&
    conflictResult.canBook;

  const isFormValid =
    !isSaving &&
    (sessionType === 'recess'
      ? true
      : sessionType === 'non_faculty'
      ? isNonFacultyValid
      : sessionType === 'multi_subject'
      ? multiSubjectValidation.isValid
      : duration === 1
      ? isOneHourValid
      : batchValidation.isValid);

  return (
    <Drawer
      isOpen={isOpen}
      onClose={closeSlotEditor}
      title={
        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold ${
              sessionType === 'recess'
                ? 'bg-emerald-100 text-emerald-700'
                : sessionType === 'non_faculty'
                ? 'bg-amber-100 text-amber-700'
                : sessionType === 'multi_subject'
                ? 'bg-violet-100 text-violet-700'
                : duration === 2
                ? 'bg-highlight-light text-highlight'
                : 'bg-primary-light text-primary'
            }`}
          >
            {sessionType === 'recess' ? (
              <Coffee className="w-4 h-4" />
            ) : sessionType === 'non_faculty' ? (
              <BookOpen className="w-4 h-4" />
            ) : sessionType === 'multi_subject' ? (
              <Layers className="w-4 h-4" />
            ) : duration === 2 ? (
              <FlaskConical className="w-4 h-4" />
            ) : (
              <Clock className="w-4 h-4" />
            )}
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">
              {assignmentId
                ? sessionType === 'recess'
                  ? 'Edit Recess Slot'
                  : sessionType === 'non_faculty'
                  ? 'Edit Non-Faculty Subject'
                  : sessionType === 'multi_subject'
                  ? 'Edit Multi-Subject Slot'
                  : 'Edit Scheduled Slot'
                : sessionType === 'recess'
                ? 'Assign Recess Break'
                : sessionType === 'non_faculty'
                ? 'Assign Non-Faculty Subject'
                : sessionType === 'multi_subject'
                ? 'Assign Multi-Subject Slot'
                : 'Assign Time Slot'}
            </h3>
            <p className="text-sm text-muted-foreground">
              {currentTargetName} ({selectedTargetType.toUpperCase()})
            </p>
          </div>
        </div>
      }
      subtitle={
        <div className="flex items-center gap-2 mt-2 font-mono text-sm">
          <span className="bg-surface px-2 py-0.5 rounded border border-border text-foreground font-bold">
            {day}
          </span>
          <span className="text-muted-foreground">
            {currentSlotObj?.start} — {endSlotTime} ({duration} hr{duration > 1 ? 's' : ''})
          </span>
        </div>
      }
    >
      <form key={`${assignmentId || 'new'}-${day}-${startSlot}`} onSubmit={handleSubmit} className="space-y-6">
        {/* Slot Duration & Type Single Line Nav */}
        <div>
          <label className="block text-sm font-bold text-foreground mb-2">
            Session Duration & Type
          </label>
          <div className="bg-surface-subtle border border-border p-1 rounded-xl grid grid-cols-2 gap-1.5 w-full">
            <button
              type="button"
              onClick={() => {
                setSessionType('lecture');
                setDuration(1);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-2.5 rounded-lg text-sm font-bold transition-all truncate select-none ${
                sessionType === 'lecture'
                  ? 'bg-surface text-primary shadow-xs border border-primary/20 font-black'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface/50'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span className="truncate">1 Hr (Lecture)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionType('lab');
                setDuration(2);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-2.5 rounded-lg text-sm font-bold transition-all truncate select-none ${
                sessionType === 'lab'
                  ? 'bg-surface text-highlight shadow-xs border border-highlight/20 font-black'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface/50'
              }`}
            >
              <FlaskConical className="w-4 h-4 shrink-0" />
              <span className="truncate">2 Hr (4B Lab)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionType('multi_subject');
                setDuration(1);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-2.5 rounded-lg text-sm font-bold transition-all truncate select-none ${
                sessionType === 'multi_subject'
                  ? 'bg-violet-100/90 text-violet-900 border border-violet-400 shadow-xs font-black'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface/50'
              }`}
            >
              <Layers className="w-4 h-4 shrink-0 text-violet-600" />
              <span className="truncate">Multi-Subject (1 Hr)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionType('non_faculty');
                setDuration(1);
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-2.5 rounded-lg text-sm font-bold transition-all truncate select-none ${
                sessionType === 'non_faculty'
                  ? 'bg-amber-100/90 text-amber-900 border border-amber-400 shadow-xs font-black'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface/50'
              }`}
            >
              <BookOpen className="w-4 h-4 shrink-0 text-amber-600" />
              <span className="truncate">Non-Faculty Subject</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSessionType('recess');
                setDuration(1);
              }}
              className={`col-span-2 flex items-center justify-center gap-2 py-2 px-2.5 rounded-lg text-sm font-bold transition-all truncate select-none ${
                sessionType === 'recess'
                  ? 'bg-emerald-100/90 text-emerald-900 border border-emerald-400 shadow-xs font-black'
                  : 'text-muted-foreground hover:text-foreground hover:bg-surface/50'
              }`}
            >
              <Coffee className="w-4 h-4 shrink-0 text-emerald-600" />
              <span className="truncate">Recess</span>
            </button>
          </div>
        </div>

        {/* ============================================================ */}
        {/* RECESS VIEW                                                  */}
        {/* ============================================================ */}
        {sessionType === 'recess' ? (
          <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-50 to-green-50/50 border-2 border-emerald-300 space-y-4 shadow-xs">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-sm shrink-0">
                <Coffee className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-extrabold text-emerald-950">Institutional Recess / Break</h4>
                  <span className="text-[10px] font-mono font-bold bg-emerald-200/90 text-emerald-900 px-2 py-0.5 rounded-full border border-emerald-300">
                    1 Hour Break
                  </span>
                </div>
                <p className="text-xs text-emerald-800 mt-1 leading-relaxed">
                  Designates this time slot as a formal recess / lunch break for <strong>{currentTargetName}</strong>.
                  No faculty, subject, or laboratory bookings are required.
                </p>
              </div>
            </div>

            <div className="p-3 bg-white/90 rounded-xl border border-emerald-200 text-xs font-mono text-emerald-900 flex items-center justify-between">
              <span className="font-semibold">Scheduled Interval:</span>
              <span className="font-bold bg-emerald-100 text-emerald-950 px-2.5 py-1 rounded-md border border-emerald-200">
                {day} • {currentSlotObj?.start} — {currentSlotObj?.end}
              </span>
            </div>
          </div>
        ) : sessionType === 'multi_subject' ? (
          /* ============================================================ */
          /* MULTI-SUBJECT MODE (1-Hour Slot, 2/3/4 Parallel Subjects)    */
          /* ============================================================ */
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-violet-50 to-indigo-50/60 border border-violet-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-violet-600 shrink-0" />
                  <span className="text-xs font-extrabold text-violet-950 uppercase tracking-wider">
                    Multi-Subject Mode
                  </span>
                </div>
                <span className="text-[10px] font-mono font-bold bg-violet-200/80 text-violet-900 px-2 py-0.5 rounded-full border border-violet-300">
                  1 Hour • Subject-Based
                </span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-semibold text-violet-900">
                  Number of Subjects in Slot:
                </span>
                <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-violet-200">
                  {([2, 3, 4] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setMultiSubjectCount(cnt)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                        multiSubjectCount === cnt
                          ? 'bg-violet-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground hover:bg-surface-subtle'
                      }`}
                    >
                      {cnt} Subjects
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {selectedTargetType !== 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                    Attending Class / Student Group *
                  </label>
                </div>
                <SearchableSelect
                  value={classId}
                  onValueChange={(val) => setClassId(val)}
                  options={classOptions}
                  placeholder="Select Attending Class"
                  searchPlaceholder="Search class by name, section, or semester…"
                  emptyMessage="No classes found matching search."
                />
              </div>
            )}

            {/* Dynamic Subject Cards (2, 3, or 4) — Subject-based, no batch assignments */}
            {multiSubjectItems.slice(0, multiSubjectCount).map((entry, idx) => {
              const style = MULTI_SUBJECT_COLORS[idx % MULTI_SUBJECT_COLORS.length];
              const entrySubj = subjectList.find((s) => s.id === entry.subjectId);
              const entryFac = facultyList.find((f) => f.id === entry.facultyId);
              const entryFacOptions = getMultiSubjectFacultyOptions(entry.subjectId);

              return (
                <div
                  key={idx}
                  className={`p-3.5 rounded-xl border ${style.border} ${style.bg} space-y-3 transition-all`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-black px-2 py-0.5 rounded-md ${style.badge} shadow-xs font-mono`}>
                        Subject {idx + 1}
                      </span>
                      {entrySubj && (
                        <span className="text-xs font-semibold text-foreground truncate max-w-[180px]">
                          {entrySubj.code}
                        </span>
                      )}
                    </div>
                    {entryFac && (
                      <span className="text-[11px] font-mono text-primary font-bold">
                        {entryFac.nickname || getFacultyInitials(entryFac)}
                      </span>
                    )}
                  </div>

                  {/* 1. Subject */}
                  <div>
                    <label className="block text-xs font-bold text-foreground mb-1.5">
                      Subject *
                    </label>
                    <SearchableSelect
                      value={entry.subjectId}
                      onValueChange={(val) => {
                        updateMultiSubjectField(idx, 'subjectId', val);
                        if (!entry.facultyId && val) {
                          const mappedFac = facultyAvailability.find(
                            (fa) => fa.isAvailable && fa.faculty.subjectIds?.includes(val)
                          );
                          if (mappedFac) {
                            const alreadyUsed = multiSubjectItems
                              .slice(0, multiSubjectCount)
                              .some((other, oIdx) => oIdx !== idx && other.facultyId === mappedFac.faculty.id);
                            if (!alreadyUsed) {
                              updateMultiSubjectField(idx, 'facultyId', mappedFac.faculty.id);
                            }
                          }
                        }
                      }}
                      options={subjectOptions.filter((o) => o.value !== '')}
                      placeholder={`Select Subject ${idx + 1} *`}
                      searchPlaceholder="Search subject by code, name, or semester…"
                      emptyMessage="No subjects found."
                    />
                  </div>

                  {/* 2. Faculty (Optional / All faculties supported) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-foreground">
                        Faculty Member (Optional)
                      </label>
                      {entry.facultyId && (
                        <button
                          type="button"
                          onClick={() => updateMultiSubjectField(idx, 'facultyId', '')}
                          className="text-[11px] text-rose-500 hover:text-rose-700 font-bold hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <SearchableSelect
                      value={entry.facultyId}
                      onValueChange={(val) => updateMultiSubjectField(idx, 'facultyId', val)}
                      options={entryFacOptions}
                      placeholder="Select Faculty (Optional)"
                      searchPlaceholder="Search any faculty by name, initials…"
                      emptyMessage="No faculty found."
                    />
                  </div>

                  {/* 3. Lecture Room (Optional) */}
                  {selectedTargetType === 'class' && (
                    <div>
                      <label className="block text-xs font-bold text-foreground mb-1.5">
                        Lecture Room (Optional)
                      </label>
                      <SearchableSelect
                        value={entry.roomId}
                        onValueChange={(val) => updateMultiSubjectField(idx, 'roomId', val)}
                        options={multiSubjectRoomOptions}
                        placeholder="Select Room (Optional)"
                        searchPlaceholder="Search room by name or building…"
                        emptyMessage="No rooms found."
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {multiSubjectValidation.errors.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                <div className="flex items-center gap-2 text-rose-700 font-bold text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Please Resolve Multi-Subject Conflicts</span>
                </div>
                <ul className="text-xs text-rose-700 space-y-0.5 list-disc pl-5">
                  {multiSubjectValidation.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {saveError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {multiSubjectValidation.isValid && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-emerald-800 text-sm font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Conflict-free 1-hour slot confirmed with <strong>{multiSubjectCount} subjects</strong>!
                </span>
              </div>
            )}
          </div>
        ) : sessionType === 'non_faculty' ? (
          /* ============================================================ */
          /* NON-FACULTY SUBJECT VIEW (Like Recess, no faculty needed)    */
          /* ============================================================ */
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50/50 border-2 border-amber-300 space-y-2 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm shrink-0">
                  <BookOpen className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-extrabold text-amber-950">Non-Faculty Subject</h4>
                    <span className="text-[10px] font-mono font-bold bg-amber-200/90 text-amber-900 px-2 py-0.5 rounded-full border border-amber-300">
                      1 Hour Slot
                    </span>
                  </div>
                  <p className="text-xs text-amber-900/90 mt-1 leading-relaxed">
                    Schedule subjects such as Open Electives (OE), Self-Study, or Library directly for{' '}
                    <strong>{currentTargetName}</strong> without requiring any faculty allocation.
                  </p>
                </div>
              </div>
            </div>

            {/* Subject Select */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-bold text-foreground">
                  Subject *
                </label>
                <span className="text-xs text-muted-foreground font-medium">No faculty required</span>
              </div>
              <SearchableSelect
                value={subjectId}
                onValueChange={(val) => setSubjectId(val)}
                options={[...subjectList]
                  .sort((a, b) => {
                    const targetClass = selectedTargetType === 'class' ? classes.find((c) => c.id === selectedTargetId) : undefined;
                    const targetSemester = targetClass?.semester;
                    if (targetSemester) {
                      if (a.semester === targetSemester && b.semester !== targetSemester) return -1;
                      if (b.semester === targetSemester && a.semester !== targetSemester) return 1;
                    }
                    return a.name.localeCompare(b.name);
                  })
                  .map((s) => ({
                    value: s.id,
                    label: s.name,
                    code: s.code,
                    badge: `${s.credits ?? 3}Cr`,
                    subLabel: `${s.type.toUpperCase()}${s.department ? ` • ${s.department}` : ''}${s.semester ? ` • Sem ${s.semester}` : ''}`,
                  }))}
                placeholder="Select Subject (e.g. Open Elective)"
                searchPlaceholder="Search subject by code, name, or semester…"
                emptyMessage="No subjects found matching search."
              />
            </div>

            {/* Location Assignment */}
            {selectedTargetType === 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-bold text-foreground">
                    Lecture Room
                  </label>
                  <span className="text-xs text-muted-foreground font-medium">Real-time occupancy check</span>
                </div>
                <SearchableSelect
                  value={roomId}
                  onValueChange={(val) => setRoomId(val)}
                  options={roomOptions}
                  placeholder="Auto-selected or choose room"
                  searchPlaceholder="Search room by name or building…"
                  emptyMessage="No rooms found."
                />
              </div>
            )}

            {/* If target is Lab/Room, which Class is attending */}
            {selectedTargetType !== 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-bold text-foreground">
                    Attending Student Group / Class *
                  </label>
                  <span className="text-xs text-muted-foreground font-medium">Class schedule check</span>
                </div>
                <SearchableSelect
                  value={classId}
                  onValueChange={(val) => setClassId(val)}
                  options={classOptions}
                  placeholder="Select Attending Class"
                  searchPlaceholder="Search class by name, semester, or section…"
                  emptyMessage="No classes found."
                />
              </div>
            )}

            {/* Conflict & Error Banners */}
            {conflictResult.errors.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Scheduling Conflict Detected</span>
                </div>
                <ul className="text-xs text-rose-700 space-y-0.5 list-disc pl-5">
                  {conflictResult.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {saveError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {isNonFacultyValid && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-emerald-800 text-sm font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Conflict-free slot confirmed! Scheduled without faculty allocation.</span>
              </div>
            )}
          </div>
        ) : duration === 2 ? (
          /* ============================================================ */
          /* 2-HOUR LAB 4-BATCH ALLOCATION (A1, A2, A3, A4)              */
          /* ============================================================ */
          <div className="space-y-5">
            <div className="flex items-center justify-between pb-1 border-b border-border">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-highlight" />
                <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                  4-Batch Allocation (A1, A2, A3, A4)
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground font-mono">
                2 Hr Practical • A1/A2 &amp; A3/A4 can share labs
              </span>
            </div>

            {/* If target is Lab/Room, which Class is attending */}
            {selectedTargetType !== 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-foreground uppercase tracking-wider">
                    Attending Class / Student Group *
                  </label>
                </div>
                <SearchableSelect
                  value={classId}
                  onValueChange={(val) => setClassId(val)}
                  options={classOptions}
                  placeholder="Select Attending Class"
                  searchPlaceholder="Search class by name, section, or semester…"
                  emptyMessage="No classes found matching search."
                />
              </div>
            )}

            {/* Common Subject Configuration / Toggle */}
            <div className="p-3.5 rounded-xl border border-highlight/30 bg-highlight/5 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Practical Subject *
                  </span>
                  <span className="text-[10px] font-bold text-highlight bg-highlight/10 border border-highlight/20 px-1.5 py-0.5 rounded">
                    Mandatory
                  </span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-foreground select-none">
                  <input
                    type="checkbox"
                    checked={sameSubjectForAllBatches}
                    onChange={(e) => handleToggleSameSubject(e.target.checked)}
                    className="rounded border-border text-highlight focus:ring-highlight/30 w-4 h-4 cursor-pointer"
                  />
                  <span>Same subject for all batches</span>
                </label>
              </div>

              {sameSubjectForAllBatches ? (
                <div>
                  <SearchableSelect
                    value={commonSubjectId}
                    onValueChange={(val) => handleCommonSubjectChange(val)}
                    options={batchSubjectOptions}
                    placeholder="Select Practical Subject for All Batches *"
                    searchPlaceholder="Search practical subject by name or code…"
                    emptyMessage="No lab subjects found."
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Applied automatically to all 4 batches (A1, A2, A3, A4). Uncheck above if you need different subjects per batch.
                  </p>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
                  <span>Individual subjects mode active. Batches can still share the same subject.</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleApplyA1SubjectToAll}
                    className="text-xs h-7 px-2.5 font-bold"
                  >
                    Copy A1 Subject to All
                  </Button>
                </div>
              )}
            </div>

            {/* 4 Batch Cards: A1, A2, A3, A4 */}
            {BATCH_KEYS.map((batchKey) => {
              const bData = batches[batchKey];
              const bFacultyOptions = getBatchFacultyOptions(bData.subjectId);
              const { badge, border, bg, title } = BATCH_COLORS[batchKey];
              const currentSubj = subjectList.find((s) => s.id === bData.subjectId);
              const currentFac = facultyList.find((f) => f.id === bData.facultyId);

              return (
                <div
                  key={batchKey}
                  className={`p-3.5 rounded-xl border ${border} ${bg} space-y-3 transition-all`}
                >
                  {/* Batch Header */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-black px-2 py-0.5 rounded-md ${badge} shadow-xs font-mono`}>
                        {title}
                      </span>
                      <span className="text-xs font-semibold text-foreground">
                        {batchKey} Practical Section
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {currentSubj && sameSubjectForAllBatches && (
                        <span className="text-[10px] font-mono text-highlight bg-highlight/10 px-1.5 py-0.5 rounded border border-highlight/20 font-bold">
                          {currentSubj.code || currentSubj.name.split(' ')[0]}
                        </span>
                      )}
                      {bData.facultyId ? (
                        <span className="text-[11px] font-mono text-primary font-bold">
                          {currentFac?.nickname || currentFac?.name?.split(' ')[0]}
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono text-muted-foreground italic">
                          No Faculty
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 1. Subject Selection (Mandatory) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-foreground">
                        Subject *
                      </label>
                      {sameSubjectForAllBatches ? (
                        <span className="text-[11px] text-highlight font-semibold">
                          Synced with all batches
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground font-medium">
                          Can be same as other batches
                        </span>
                      )}
                    </div>
                    <SearchableSelect
                      value={bData.subjectId}
                      onValueChange={(val) => handleBatchSubjectChange(batchKey, val)}
                      options={batchSubjectOptions}
                      placeholder="Select Practical Subject *"
                      searchPlaceholder="Search practical subject by name or code…"
                      emptyMessage="No lab subjects found."
                    />
                  </div>

                  {/* 2. Faculty Selection (Optional) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <label className="block text-xs font-bold text-foreground">
                          Faculty Member
                        </label>
                        <span className="text-[10px] font-bold text-muted-foreground bg-surface border border-border px-1.5 py-0.2 rounded">
                          Optional
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground font-medium">Pre-filtered availability</span>
                        {bData.facultyId && (
                          <button
                            type="button"
                            onClick={() => updateBatchField(batchKey, 'facultyId', '')}
                            className="text-[11px] text-rose-500 hover:text-rose-700 font-bold hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    <SearchableSelect
                      value={bData.facultyId}
                      onValueChange={(val) => updateBatchField(batchKey, 'facultyId', val)}
                      options={bFacultyOptions}
                      placeholder="Select Faculty (Optional)"
                      searchPlaceholder="Search faculty by name, initials…"
                      emptyMessage="No faculty found."
                    />
                  </div>

                  {/* 3. Lab Facility */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-foreground">
                        Lab Facility *
                      </label>
                      <span className="text-xs text-muted-foreground font-medium">Real-time lab status</span>
                    </div>
                    <SearchableSelect
                      value={bData.labId}
                      onValueChange={(val) => updateBatchField(batchKey, 'labId', val)}
                      options={labOptions}
                      placeholder="Select Lab Facility"
                      searchPlaceholder="Search lab by name or location…"
                      emptyMessage="No labs found."
                    />
                  </div>
                </div>
              );
            })}

            {/* Batch Validation Error Alerts */}
            {batchValidation.errors.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                <div className="flex items-center gap-2 text-rose-700 font-bold text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Please Resolve Batch Conflicts</span>
                </div>
                <ul className="text-xs text-rose-700 space-y-0.5 list-disc pl-5">
                  {batchValidation.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : (
          /* ============================================================ */
          /* 1-HOUR LECTURE STANDARD FORM (Column alignment: Subject -> Faculty) */
          /* ============================================================ */
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-1 border-b border-border">
              <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                Subject & Faculty Association
              </span>
              <span className="text-[11px] text-muted-foreground font-medium">
                All {availableSubjects.length} subjects & {facultyAvailability.length} faculties • Pick either first
              </span>
            </div>

            {/* 1. Subject Select */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-bold text-foreground">
                  Subject {!facultyId ? '*' : ''}
                </label>
                {subjectId && facultyId && (
                  <button
                    type="button"
                    onClick={() => {
                      setSubjectId('');
                      setHasManuallyPickedSubject(true);
                    }}
                    className="text-[11px] text-rose-500 hover:text-rose-700 font-bold hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>

              <SearchableSelect
                value={subjectId}
                onValueChange={(val) => handleSubjectChange(val)}
                options={subjectOptions}
                placeholder="Select Subject"
                searchPlaceholder="Search subject by code, name, or semester…"
                emptyMessage="No subjects found matching search."
              />
            </div>

            {/* 2. Faculty Select (Displays ALL faculties in column below Subject) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-sm font-bold text-foreground">
                  Faculty Member {selectedSubjectRequiresFaculty ? '*' : '(Optional)'}
                </label>
                {facultyId && (!selectedSubjectRequiresFaculty || !subjectId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFacultyId('');
                      setHasManuallyPickedFaculty(true);
                    }}
                    className="text-[11px] text-rose-500 hover:text-rose-700 font-bold hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>

              <SearchableSelect
                value={facultyId}
                onValueChange={(val) => handleFacultyChange(val)}
                options={facultyOptions}
                placeholder={selectedSubjectRequiresFaculty ? 'Select Faculty Member' : 'Optional — leave blank if not required'}
                searchPlaceholder="Search any faculty by name, initials, or designation…"
                emptyMessage="No faculty found."
              />
            </div>

            {/* Location Assignment */}
            {selectedTargetType === 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-bold text-foreground">
                    Lecture Room
                  </label>
                  <span className="text-xs text-muted-foreground font-medium">Real-time occupancy check</span>
                </div>
                <SearchableSelect
                  value={roomId}
                  onValueChange={(val) => setRoomId(val)}
                  options={roomOptions}
                  placeholder="Auto-selected or choose room"
                  searchPlaceholder="Search room by name or building…"
                  emptyMessage="No rooms found."
                />
              </div>
            )}

            {/* If target is Lab/Room, which Class is attending */}
            {selectedTargetType !== 'class' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-sm font-bold text-foreground">
                    Attending Student Group / Class *
                  </label>
                  <span className="text-xs text-muted-foreground font-medium">Class schedule check</span>
                </div>
                <SearchableSelect
                  value={classId}
                  onValueChange={(val) => setClassId(val)}
                  options={classOptions}
                  placeholder="Select Attending Class"
                  searchPlaceholder="Search class by name, semester, or section…"
                  emptyMessage="No classes found."
                />
              </div>
            )}

            {/* Conflict & Warning Banners for 1-hr */}
            {conflictResult.errors.length > 0 && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Scheduling Conflict Detected</span>
                </div>
                <ul className="text-xs text-rose-700 space-y-0.5 list-disc pl-5">
                  {conflictResult.errors.map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* API Save Error */}
            {saveError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-700 text-sm font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            {isOneHourValid && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-emerald-800 text-sm font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  {facultyId ? (
                    <>
                      Conflict-free slot confirmed! Faculty hours:{' '}
                      <strong>
                        {conflictResult.facultyAllocatedHours + duration} / {conflictResult.facultyMaxHours} hrs
                      </strong>
                    </>
                  ) : (
                    <>Conflict-free slot confirmed! Non-faculty subject (no faculty allocation required).</>
                  )}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Form Action Controls */}
        <div className="pt-4 border-t border-border flex items-center justify-between gap-3 sticky bottom-0 bg-surface/95 backdrop-blur-xs py-2">
          {assignmentId ? (
            <Button
              type="button"
              variant="danger"
              size="md"
              onClick={handleDelete}
              className="gap-1.5 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Slot
            </Button>
          ) : (
            <Button type="button" variant="ghost" size="md" onClick={closeSlotEditor}>
              Cancel
            </Button>
          )}

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={!isFormValid || isSaving}
              className="gap-2"
            >
              {isSaving ? (
                <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {isSaving
                ? 'Saving...'
                : sessionType === 'recess'
                ? assignmentId
                  ? 'Save Recess'
                  : 'Confirm Recess'
                : sessionType === 'non_faculty'
                ? assignmentId
                  ? 'Save Changes'
                  : 'Confirm Non-Faculty Slot'
                : sessionType === 'multi_subject'
                ? assignmentId
                  ? 'Save Multi-Subject Slot'
                  : `Confirm ${multiSubjectCount} Subjects`
                : assignmentId
                ? 'Save Changes'
                : 'Confirm Assignment'}
            </Button>
          </div>
        </div>
      </form>
    </Drawer>
  );
}
