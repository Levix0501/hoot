---
'hoot': patch
---

Fixed the sidebar resource usage readout on Windows so each session reports its own processor and memory use instead of matching System Idle Process, excludes the background PowerShell reader from Hoot's own usage, and reports private working set memory matching Task Manager.
