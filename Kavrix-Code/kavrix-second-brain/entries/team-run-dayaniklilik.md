---
{"id":"team-run-dayaniklilik","type":"karar","title":"Takım çalışması dayanıklılığı: devam noktası, hata izolasyonu, QA doğrulama","tags":["office.cjs","team","resume","qa"]}
---
- `Office.team()` şu metotlara bölündü: teamSetup / planTeam / prepareJobs / executeJobs / performJob / qaGate / qaCheck / reviewTeam / record.
- Devam noktası `task.teamRun={plan,jobs,outputs}` (iş başına 6000 karakter). "Kaldığı yerden devam" plansız ve biten işler atlanarak sürer; normal başlatma bu kaydı siler.
- İş dalgaları `Promise.allSettled` ile koşar. Hata veren işin dışındaki işler ve bağımsız dallar tamamlanır, en sonda toplu hata atılır.
- QA "geçti" der ama aynı ajanın bu iş sırasında çalıştırdığı test komutu kalmışsa (`task.verification.source==='command'`) sonuç reddedilir.
- Takım limitlerine `maxParallel` (1-8, varsayılan 3) ve `jobMinutes` (1-240) eklendi. Motor kotası %90'ı aşınca dalga 1 işe iner.
- Eş zamanlı yazma çakışmaları `runs.get(task).conflicts` alanına düşer ve lider incelemesine "Office warnings" olarak eklenir.
- Testler: `tests/team-run.test.cjs`.
