export const demoDate = "2026-11-30";
export const projectNames = [
  "Robot arm calibration",
  "Terrain-aware locomotion",
  "Conference manuscript",
];
export type Task = {
  id: string;
  title: string;
  project: string;
  priority: string;
  due: string;
  done: boolean;
};
export const tasksSeed: Task[] = [
  {
    id: "t1",
    title: "Validate joint offset estimates",
    project: projectNames[0],
    priority: "P0",
    due: demoDate,
    done: false,
  },
  {
    id: "t2",
    title: "Review ablation results",
    project: projectNames[1],
    priority: "P1",
    due: "2026-12-02",
    done: false,
  },
  {
    id: "t3",
    title: "Revise the methods section",
    project: projectNames[2],
    priority: "P1",
    due: "2026-12-04",
    done: false,
  },
  {
    id: "t4",
    title: "Prepare calibration dataset",
    project: projectNames[0],
    priority: "P2",
    due: demoDate,
    done: true,
  },
  {
    id: "t5",
    title: "Check camera extrinsics",
    project: projectNames[0],
    priority: "P2",
    due: demoDate,
    done: true,
  },
];
export const blocks = [
  {
    start: "09:00",
    end: "10:30",
    title: "Calibration experiments",
    category: "Research",
    location: "Robotics lab",
    color: "violet",
    project: 0,
  },
  {
    start: "11:00",
    end: "12:00",
    title: "Lab group meeting",
    category: "Meeting",
    location: "HKU campus",
    color: "blue",
    project: 1,
  },
  {
    start: "14:00",
    end: "16:00",
    title: "Manuscript writing",
    category: "Writing",
    location: "Focus block",
    color: "sage",
    project: 2,
  },
  {
    start: "16:30",
    end: "17:00",
    title: "Weekly planning",
    category: "Planning",
    location: "Personal workspace",
    color: "sand",
    project: -1,
  },
];
export const suggestions = [
  {
    id: "s1",
    title: "Prepare a calibration update",
    source: "Gmail",
    sender: "Lab coordinator · example.invalid",
    evidence:
      "Please bring a short calibration update to Thursday’s discussion.",
    due: "2026-12-03",
    project: projectNames[0],
  },
  {
    id: "s2",
    title: "Review the revised figure set",
    source: "Outlook",
    sender: "Research collaborator · example.invalid",
    evidence: "Could you check the new figures before Friday?",
    due: "2026-12-04",
    project: projectNames[2],
  },
];
export function dayOffset(date: string) {
  return Math.round((Date.parse(date) - Date.parse(demoDate)) / 86400000);
}
