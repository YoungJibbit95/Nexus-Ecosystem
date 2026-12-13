import { useEffect, useMemo } from 'react'
import { useVisibleClock } from '../useVisibleClock'
import { selectPlanningToday } from '@nexus/core/planning/today'
import { zonedDate, type TaskRecord } from '@nexus/core/planning/domain'
import { planningDayHorizon } from '@nexus/core/planning/planningTime'
import { useApp } from '../../store/appStore'
import { planningCommands, usePlanning } from '../../store/planningStore'

export function usePlanningToday() {
  const planning = usePlanning(), tasks = useApp(state => state.tasks), reminders = useApp(state => state.reminders)
  const now = useVisibleClock(60_000).toISOString()
  useEffect(() => { void planningCommands.ready().catch(() => {}) }, [])
  return useMemo(() => {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', day = zonedDate(now, timeZone)
    return selectPlanningToday({ tasks: tasks as unknown as TaskRecord[], planning, reminders, day, timeZone, horizon: planningDayHorizon(day, timeZone), now })
  }, [tasks, reminders, planning, now])
}
