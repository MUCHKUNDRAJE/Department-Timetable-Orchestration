import {
  AdvancedLabSubjectGroup,
  Assignment,
  CollegeClass,
  Day,
  Faculty,
  Lab,
  LabBatch,
  MultiSubjectSlotItem,
  Room,
  Subject,
  ConflictCheckResult,
} from '@/types/timetable';
import { TIME_SLOTS } from './constants';

export interface CheckConflictParams {
  assignments: Assignment[];
  facultyList: Faculty[];
  classList: CollegeClass[];
  labList: Lab[];
  roomList: Room[];
  subjectList: Subject[];
  assignmentToValidate: {
    id?: string; // If editing existing
    day: Day;
    startSlot: number;
    duration: 1 | 2;
    targetType: 'class' | 'lab' | 'room';
    targetId: string;
    facultyId: string;
    subjectId: string;
    roomId?: string;
    labId?: string;
    classId?: string;
    labBatches?: LabBatch[];
    multiSubjects?: MultiSubjectSlotItem[];
    advancedLabSubjects?: AdvancedLabSubjectGroup[];
    sharedGroupId?: string;
  };
}

/**
 * Returns true if the given assignment involves the specified faculty member
 * either as primary facultyId or inside any 4-batch labBatches, multiSubjects, or advancedLabSubjects entry.
 */
export function assignmentIncludesFaculty(a: Assignment, facultyId: string): boolean {
  if (!facultyId || a.isRecess) return false;
  if (a.facultyId === facultyId) return true;
  if (a.labBatches && a.labBatches.length > 0 && a.labBatches.some((b) => b.facultyId === facultyId)) {
    return true;
  }
  if (a.multiSubjects && a.multiSubjects.length > 0 && a.multiSubjects.some((m) => m.facultyId === facultyId)) {
    return true;
  }
  if (a.advancedLabSubjects && a.advancedLabSubjects.length > 0) {
    return a.advancedLabSubjects.some(
      (g) => Array.isArray(g.batches) && g.batches.some((b) => b.facultyId === facultyId)
    );
  }
  return false;
}

/**
 * Returns true if the given assignment uses the specified room
 * either as target, primary roomId, or inside any Multi-Subject Mode entry.
 */
export function assignmentIncludesRoom(a: Assignment, roomId: string): boolean {
  if (!roomId || a.isRecess) return false;
  if (a.targetType === 'room' && a.targetId === roomId) return true;
  if (a.roomId === roomId) return true;
  if (a.multiSubjects && a.multiSubjects.length > 0) {
    return a.multiSubjects.some((m) => m.roomId === roomId);
  }
  return false;
}

/**
 * Returns true if the given assignment uses the specified lab facility
 * either as target, primary labId, inside 4-batch labBatches, or inside advancedLabSubjects.
 */
export function assignmentIncludesLab(a: Assignment, labId: string): boolean {
  if (!labId || a.isRecess) return false;
  if (a.targetType === 'lab' && a.targetId === labId) return true;
  if (a.labId === labId) return true;
  if (a.labBatches && a.labBatches.length > 0 && a.labBatches.some((b) => b.labId === labId)) {
    return true;
  }
  if (a.advancedLabSubjects && a.advancedLabSubjects.length > 0) {
    return a.advancedLabSubjects.some(
      (g) => Array.isArray(g.batches) && g.batches.some((b) => b.labId === labId)
    );
  }
  return false;
}

/**
 * Calculates total weekly hours currently allocated to a faculty member.
 * Deduplicates assignments sharing the same sharedGroupId so shared multi-class sessions count once.
 */
export function calculateFacultyAllocatedHours(
  facultyId: string,
  assignments: Assignment[],
  excludeAssignmentId?: string,
  excludeSharedGroupId?: string
): number {
  const seenSharedGroups = new Set<string>();
  return assignments
    .filter((a) => {
      if (a.id === excludeAssignmentId) return false;
      if (excludeSharedGroupId && a.sharedGroupId === excludeSharedGroupId) return false;
      if (!assignmentIncludesFaculty(a, facultyId)) return false;
      if (a.sharedGroupId) {
        if (seenSharedGroups.has(a.sharedGroupId)) return false;
        seenSharedGroups.add(a.sharedGroupId);
      }
      return true;
    })
    .reduce((sum, a) => sum + (a.duration || 1), 0);
}

/**
 * Returns whether a given slot interval [startSlot, startSlot + duration - 1] overlaps with an assignment
 */
export function isSlotOverlapping(
  slotA: number,
  durationA: number,
  slotB: number,
  durationB: number
): boolean {
  const startA = slotA;
  const endA = slotA + durationA;
  const startB = slotB;
  const endB = slotB + durationB;
  return Math.max(startA, startB) < Math.min(endA, endB);
}

/**
 * Comprehensive Conflict Detection Engine
 */
export function checkAssignmentConflict(params: CheckConflictParams): ConflictCheckResult {
  const {
    assignments,
    facultyList,
    classList,
    labList,
    roomList,
    subjectList,
    assignmentToValidate: item,
  } = params;

  const errors: string[] = [];
  const warnings: string[] = [];

  const faculty = facultyList.find((f) => f.id === item.facultyId);
  const subject = subjectList.find((s) => s.id === item.subjectId);
  const slotInfo = TIME_SLOTS[item.startSlot];

  // 1. Boundary Check: A 2-hour session cannot start at the final slot (slot 7: 4-5 PM)
  if (item.duration === 2 && item.startSlot >= 7) {
    errors.push('A 2-hour session cannot be scheduled in the last slot (4:00 PM - 5:00 PM) as it extends beyond institutional working hours.');
  }

  // 2. Faculty Teaching Capability Check: Can this faculty teach this subject?
  if (faculty && subject && !faculty.subjectIds.includes(subject.id)) {
    warnings.push(`${faculty.name} is not officially mapped to teach ${subject.code} (${subject.name}).`);
  }

  // 3. Faculty Max Weekly Hours Check
  const maxWeeklyHours = faculty?.maxWeeklyHours ?? 20;
  const currentHours = faculty ? calculateFacultyAllocatedHours(faculty.id, assignments, item.id, item.sharedGroupId) : 0;
  const projectedHours = currentHours + item.duration;

  if (faculty && projectedHours > maxWeeklyHours) {
    errors.push(
      `Weekly Hours Limit Exceeded: ${faculty.name} has currently allocated ${currentHours}/${maxWeeklyHours} hrs. Adding this ${item.duration}-hour slot would result in ${projectedHours} hrs (exceeding maximum allowance by ${projectedHours - maxWeeklyHours} hr).`
    );
  }

  // Filter other assignments on the same day (excluding the one being edited)
  const otherAssignmentsSameDay = assignments.filter(
    (a) => a.day === item.day && a.id !== item.id
  );

  for (const existing of otherAssignmentsSameDay) {
    if (item.sharedGroupId && existing.sharedGroupId === item.sharedGroupId) continue;

    const overlaps = isSlotOverlapping(
      item.startSlot,
      item.duration,
      existing.startSlot,
      existing.duration
    );

    if (!overlaps) continue;

    const existingFaculty = facultyList.find((f) => f.id === existing.facultyId);
    const existingSubject = subjectList.find((s) => s.id === existing.subjectId);
    const existingClass = classList.find((c) => c.id === (existing.targetType === 'class' ? existing.targetId : existing.classId));
    const existingRoom = roomList.find((r) => r.id === (existing.targetType === 'room' ? existing.targetId : existing.roomId));
    const existingLab = labList.find((l) => l.id === (existing.targetType === 'lab' ? existing.targetId : existing.labId));

    const existingTimeDesc = `${TIME_SLOTS[existing.startSlot]?.shortLabel ?? existing.startSlot}`;

    // 4. Double Booking Check for Faculty (including all 4-batch lab entries)
    if (item.facultyId && assignmentIncludesFaculty(existing, item.facultyId)) {
      const targetDesc = existingClass?.name || existingRoom?.name || existingLab?.name || 'another session';
      const matchedBatch = existing.labBatches?.find((b) => b.facultyId === item.facultyId);
      const batchSubj = matchedBatch?.subjectId
        ? subjectList.find((s) => s.id === matchedBatch.subjectId)
        : existingSubject;
      const batchTag = matchedBatch ? ` (${matchedBatch.id})` : '';
      errors.push(
        `Faculty Double-Booking: ${faculty?.name || 'Selected Faculty'} is already scheduled for ${batchSubj?.code || 'a session'}${batchTag} with ${targetDesc} at ${item.day} (${existingTimeDesc}).`
      );
    }

    // 5. Target Entity Conflict Check (Class / Lab / Room being scheduled)
    if (item.targetType === existing.targetType && item.targetId === existing.targetId) {
      const entityName =
        item.targetType === 'class'
          ? classList.find((c) => c.id === item.targetId)?.name
          : item.targetType === 'lab'
          ? labList.find((l) => l.id === item.targetId)?.name
          : roomList.find((r) => r.id === item.targetId)?.name;

      errors.push(
        `Target Busy: ${entityName || 'This entity'} already has an active session (${existingSubject?.code || 'Session'} with ${existingFaculty?.name || 'No Faculty'}) during this time on ${item.day}.`
      );
    }

    // 6. Cross-Entity Room Conflict (including Multi-Subject Mode rooms)
    if (item.roomId && assignmentIncludesRoom(existing, item.roomId)) {
      const room = roomList.find((r) => r.id === item.roomId);
      errors.push(
        `Room Collision: Room ${room?.name || item.roomId} is already occupied by ${existingClass?.name || 'another group'} (${existingSubject?.code || 'Session'}) at this time.`
      );
    }

    // 7. Cross-Entity Lab Conflict (including all 4-batch lab entries)
    if (item.labId && assignmentIncludesLab(existing, item.labId)) {
      const lab = labList.find((l) => l.id === item.labId);
      errors.push(
        `Lab Collision: ${lab?.name || item.labId} is already reserved by ${existingClass?.name || 'another group'} at this time.`
      );
    }
  }

  return {
    hasConflict: errors.length > 0,
    canBook: errors.length === 0,
    errors,
    warnings,
    facultyAllocatedHours: currentHours,
    facultyMaxHours: maxWeeklyHours,
  };
}

/**
 * Returns available faculty list with real-time conflict status for a specific slot.
 */
export function getFacultyAvailabilityForSlot(
  day: Day,
  startSlot: number,
  duration: 1 | 2,
  assignments: Assignment[],
  facultyList: Faculty[],
  excludeAssignmentId?: string,
  subjectList: Subject[] = [],
  classList: CollegeClass[] = [],
  labList: Lab[] = [],
  roomList: Room[] = [],
  excludeSharedGroupId?: string
) {
  return facultyList.map((faculty) => {
    const allocatedHours = calculateFacultyAllocatedHours(faculty.id, assignments, excludeAssignmentId, excludeSharedGroupId);
    const wouldExceedHours = allocatedHours + duration > faculty.maxWeeklyHours;

    // Check if double-booked (primary facultyId, labBatches, multiSubjects, or advancedLabSubjects)
    const conflictingAssignment = assignments.find((a) => {
      if (a.id === excludeAssignmentId) return false;
      if (excludeSharedGroupId && a.sharedGroupId === excludeSharedGroupId) return false;
      if (a.day !== day) return false;
      if (!assignmentIncludesFaculty(a, faculty.id)) return false;
      return isSlotOverlapping(startSlot, duration, a.startSlot, a.duration);
    });

    const isAvailable = !conflictingAssignment && !wouldExceedHours;

    let conflictReason = '';
    let conflictDetail = '';

    if (conflictingAssignment) {
      const slotLabel = TIME_SLOTS[conflictingAssignment.startSlot]?.shortLabel ?? '';
      const matchedBatch = conflictingAssignment.labBatches?.find((b) => b.facultyId === faculty.id);
      const matchedMulti = conflictingAssignment.multiSubjects?.find((m) => m.facultyId === faculty.id);
      let matchedAdvGroup: AdvancedLabSubjectGroup | undefined;
      let matchedAdvBatch: AdvancedLabSubjectGroup['batches'][number] | undefined;
      if (conflictingAssignment.advancedLabSubjects) {
        for (const grp of conflictingAssignment.advancedLabSubjects) {
          const foundB = grp.batches?.find((b) => b.facultyId === faculty.id);
          if (foundB) {
            matchedAdvGroup = grp;
            matchedAdvBatch = foundB;
            break;
          }
        }
      }

      const effectiveSubjId =
        matchedBatch?.subjectId ||
        matchedAdvGroup?.subjectId ||
        matchedMulti?.subjectId ||
        conflictingAssignment.subjectId;
      const effectiveLabId =
        matchedBatch?.labId ||
        matchedAdvBatch?.labId ||
        conflictingAssignment.labId;
      const effectiveRoomId = matchedMulti?.roomId || conflictingAssignment.roomId;
      const subjCode = subjectList.find((s) => s.id === effectiveSubjId)?.code || '';

      // Determine class name
      let className = '';
      if (conflictingAssignment.targetType === 'class') {
        className = classList.find((c) => c.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.classId) {
        className = classList.find((c) => c.id === conflictingAssignment.classId)?.name || '';
      }

      // Determine venue
      let venueName = '';
      if (conflictingAssignment.targetType === 'lab') {
        venueName = labList.find((l) => l.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.targetType === 'room') {
        venueName = roomList.find((r) => r.id === conflictingAssignment.targetId)?.name || '';
      } else if (effectiveLabId) {
        venueName = labList.find((l) => l.id === effectiveLabId)?.name || '';
      } else if (effectiveRoomId) {
        venueName = roomList.find((r) => r.id === effectiveRoomId)?.name || '';
      }

      conflictReason = `Busy at ${slotLabel}`;
      const parts = [];
      if (subjCode) parts.push(subjCode);
      if (matchedBatch) parts.push(`Batch ${matchedBatch.id}`);
      if (matchedAdvBatch) parts.push(`Adv ${matchedAdvBatch.id}`);
      if (matchedMulti) parts.push('Multi-Subj');
      if (className) parts.push(className);
      if (venueName) parts.push(venueName);
      conflictDetail = parts.join(' · ');
    } else if (wouldExceedHours) {
      conflictReason = `Max hours reached (${allocatedHours}/${faculty.maxWeeklyHours}h)`;
      conflictDetail = '';
    }

    return {
      faculty,
      isAvailable,
      allocatedHours,
      maxHours: faculty.maxWeeklyHours,
      conflictReason,
      conflictDetail,
      conflictingAssignment,
    };
  });
}

/**
 * Returns available room list with real-time conflict status for a specific slot.
 */
export function getRoomAvailabilityForSlot(
  day: Day,
  startSlot: number,
  duration: 1 | 2,
  assignments: Assignment[],
  roomList: Room[],
  excludeAssignmentId?: string,
  subjectList: Subject[] = [],
  classList: CollegeClass[] = [],
  facultyList: Faculty[] = [],
  excludeSharedGroupId?: string
) {
  return roomList.map((room) => {
    // Find if any assignment on this day & slot is using this room (including Multi-Subject Mode)
    const conflictingAssignment = assignments.find((a) => {
      if (a.id === excludeAssignmentId) return false;
      if (excludeSharedGroupId && a.sharedGroupId === excludeSharedGroupId) return false;
      if (a.day !== day) return false;

      if (!assignmentIncludesRoom(a, room.id)) return false;
      return isSlotOverlapping(startSlot, duration, a.startSlot, a.duration);
    });

    const isAvailable = !conflictingAssignment;
    let conflictReason = '';
    let conflictDetail = '';

    if (conflictingAssignment) {
      const slotLabel = TIME_SLOTS[conflictingAssignment.startSlot]?.shortLabel ?? '';
      const matchedMulti = conflictingAssignment.multiSubjects?.find((m) => m.roomId === room.id);
      const effectiveSubjId = matchedMulti?.subjectId || conflictingAssignment.subjectId;
      const effectiveFacId = matchedMulti?.facultyId || conflictingAssignment.facultyId;
      const subj = subjectList.find((s) => s.id === effectiveSubjId);
      const fac = facultyList.find((f) => f.id === effectiveFacId);
      
      let className = '';
      if (conflictingAssignment.targetType === 'class') {
        className = classList.find((c) => c.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.classId) {
        className = classList.find((c) => c.id === conflictingAssignment.classId)?.name || '';
      }

      conflictReason = `In use at ${slotLabel}`;
      const parts = [];
      if (subj?.code) parts.push(subj.code);
      if (className) parts.push(className);
      if (fac?.name) parts.push(`(${fac.name})`);
      conflictDetail = parts.join(' · ');
    }

    return {
      room,
      isAvailable,
      conflictReason,
      conflictDetail,
      conflictingAssignment,
    };
  });
}

/**
 * Returns available lab list with real-time conflict status for a specific slot.
 */
export function getLabAvailabilityForSlot(
  day: Day,
  startSlot: number,
  duration: 1 | 2,
  assignments: Assignment[],
  labList: Lab[],
  excludeAssignmentId?: string,
  subjectList: Subject[] = [],
  classList: CollegeClass[] = [],
  facultyList: Faculty[] = [],
  excludeSharedGroupId?: string
) {
  return labList.map((lab) => {
    // Find if any assignment on this day & slot is using this lab (labBatches or advancedLabSubjects)
    const conflictingAssignment = assignments.find((a) => {
      if (a.id === excludeAssignmentId) return false;
      if (excludeSharedGroupId && a.sharedGroupId === excludeSharedGroupId) return false;
      if (a.day !== day) return false;

      if (!assignmentIncludesLab(a, lab.id)) return false;
      return isSlotOverlapping(startSlot, duration, a.startSlot, a.duration);
    });

    const isAvailable = !conflictingAssignment;
    let conflictReason = '';
    let conflictDetail = '';

    if (conflictingAssignment) {
      const slotLabel = TIME_SLOTS[conflictingAssignment.startSlot]?.shortLabel ?? '';
      const matchedBatch = conflictingAssignment.labBatches?.find((b) => b.labId === lab.id);
      let matchedAdvGroup: AdvancedLabSubjectGroup | undefined;
      let matchedAdvBatch: AdvancedLabSubjectGroup['batches'][number] | undefined;
      if (conflictingAssignment.advancedLabSubjects) {
        for (const grp of conflictingAssignment.advancedLabSubjects) {
          const foundB = grp.batches?.find((b) => b.labId === lab.id);
          if (foundB) {
            matchedAdvGroup = grp;
            matchedAdvBatch = foundB;
            break;
          }
        }
      }
      const effectiveSubjId =
        matchedBatch?.subjectId ||
        matchedAdvGroup?.subjectId ||
        conflictingAssignment.subjectId;
      const effectiveFacId =
        matchedBatch?.facultyId ||
        matchedAdvBatch?.facultyId ||
        conflictingAssignment.facultyId;
      const subj = subjectList.find((s) => s.id === effectiveSubjId);
      const fac = facultyList.find((f) => f.id === effectiveFacId);
      
      let className = '';
      if (conflictingAssignment.targetType === 'class') {
        className = classList.find((c) => c.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.classId) {
        className = classList.find((c) => c.id === conflictingAssignment.classId)?.name || '';
      }

      conflictReason = `In use at ${slotLabel}`;
      const parts = [];
      if (subj?.code) parts.push(subj.code);
      if (matchedBatch) parts.push(`Batch ${matchedBatch.id}`);
      if (matchedAdvBatch) parts.push(`Adv ${matchedAdvBatch.id}`);
      if (className) parts.push(className);
      if (fac?.name) parts.push(`(${fac.name})`);
      conflictDetail = parts.join(' · ');
    }

    return {
      lab,
      isAvailable,
      conflictReason,
      conflictDetail,
      conflictingAssignment,
    };
  });
}

/**
 * Returns available class list with real-time conflict status for a specific slot.
 */
export function getClassAvailabilityForSlot(
  day: Day,
  startSlot: number,
  duration: 1 | 2,
  assignments: Assignment[],
  classList: CollegeClass[],
  excludeAssignmentId?: string,
  subjectList: Subject[] = [],
  labList: Lab[] = [],
  roomList: Room[] = [],
  excludeSharedGroupId?: string
) {
  return classList.map((cls) => {
    const conflictingAssignment = assignments.find((a) => {
      if (a.id === excludeAssignmentId) return false;
      if (excludeSharedGroupId && a.sharedGroupId === excludeSharedGroupId) return false;
      if (a.day !== day) return false;

      const isThisClassInvolved =
        (a.targetType === 'class' && a.targetId === cls.id) || a.classId === cls.id;

      if (!isThisClassInvolved) return false;
      return isSlotOverlapping(startSlot, duration, a.startSlot, a.duration);
    });

    const isAvailable = !conflictingAssignment;
    let conflictReason = '';
    let conflictDetail = '';

    if (conflictingAssignment) {
      const slotLabel = TIME_SLOTS[conflictingAssignment.startSlot]?.shortLabel ?? '';
      const subj = subjectList.find((s) => s.id === conflictingAssignment.subjectId);
      
      let venueName = '';
      if (conflictingAssignment.targetType === 'lab') {
        venueName = labList.find((l) => l.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.targetType === 'room') {
        venueName = roomList.find((r) => r.id === conflictingAssignment.targetId)?.name || '';
      } else if (conflictingAssignment.labId) {
        venueName = labList.find((l) => l.id === conflictingAssignment.labId)?.name || '';
      } else if (conflictingAssignment.roomId) {
        venueName = roomList.find((r) => r.id === conflictingAssignment.roomId)?.name || '';
      }

      conflictReason = `Busy at ${slotLabel}`;
      const parts = [];
      if (subj?.code) parts.push(subj.code);
      if (venueName) parts.push(venueName);
      conflictDetail = parts.join(' · ');
    }

    return {
      collegeClass: cls,
      isAvailable,
      conflictReason,
      conflictDetail,
      conflictingAssignment,
    };
  });
}
