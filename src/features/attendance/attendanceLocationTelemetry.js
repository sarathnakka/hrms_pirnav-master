function getEmittedStages(attempt) {
  if (!attempt.emittedLocationStages) attempt.emittedLocationStages = new Set();
  return attempt.emittedLocationStages;
}

function emitStageOnce(attempt, event) {
  if (!attempt?.timing || !event?.stage) return false;
  const emittedStages = getEmittedStages(attempt);
  if (emittedStages.has(event.stage)) return false;
  emittedStages.add(event.stage);
  attempt.timing.mark(event.stage, event);
  return true;
}

export function recordAttendanceLocationStage(attempt, event) {
  if (!attempt || attempt.cancelled || !event?.stage) return false;
  if (!attempt.locationStages) attempt.locationStages = {};
  if (!attempt.locationStages[event.stage]) {
    attempt.locationStages[event.stage] = event;
  }
  return emitStageOnce(attempt, attempt.locationStages[event.stage]);
}

export function attachAttendanceLocationTiming(attempt, timing) {
  if (!attempt || !timing) return;
  attempt.timing = timing;
  Object.values(attempt.locationStages || {}).forEach((event) => {
    emitStageOnce(attempt, event);
  });
}
