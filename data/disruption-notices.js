var DISRUPTION_DATA = {
  "generated_at": "2026-12-03T06:45:00+09:00",
  "checked_at": "2026-12-03T06:45:00+09:00",
  "checked_window_jst": "2026-12-03 06:39–06:45 JST",
  "timezone": "Asia/Tokyo",
  "is_realtime": false,
  "stale_after_hours": 12,
  "coverage": "partial",
  "coverage_note": "一部の公式お知らせを確認した参考情報です。JR九州の運行情報はメンテナンス表示のままで、久大本線の現在の遅れは未確認です。九州のりものinfo.comはこの確認では503でした。最新状況は各社公式サイトでご確認ください。",
  "safe_empty_message": "確認した情報源では、由布院に関係する運休・遅延のお知らせは見つかりませんでした。未確認の路線・情報源があります。平常運行を保証するものではありません。",
  "safe_failed_message": "最新情報を確認できません。前回確認時の参考情報です。公式サイトでご確認ください。",
  "current_relevant_notices": [
    {
      "id": "kamenoi-yufurin-20261017",
      "route": "観光快速ゆふりん",
      "operator": "亀の井バス",
      "type": "suspension",
      "summary": "観光快速ゆふりんは10月17日から当面、全便運休です。由布院方面は別府駅西口発の36番湯布院線をご確認ください。",
      "effective_from": "2026-10-17",
      "effective_until": null,
      "source_url": "https://kamenoibus.com/archive/3724.html",
      "source_list_url": "https://kamenoibus.com/archive/category/information",
      "source_listed_date": "2026-09-30",
      "source_time_note": "一覧の掲載日は2026年9月30日です。2026年12月3日朝に原文を再確認し、実施日は2026年10月17日から当面、対象は観光快速ゆふりんの全便運休のままでした。記事の更新表示は2026年09月30日です。発表時刻の表示はなく、時刻は補っていません。",
      "relevance": "告知が由布院方面と、代わりに見る36番湯布院線を示しています。"
    },
    {
      "id": "kamenoi-yunokaze-20261203",
      "route": "ゆのかぜ（別府–湯布院コース）",
      "operator": "亀の井バス",
      "type": "suspension",
      "summary": "ゆのかぜは2026年12月3日（木）、車両の定期点検のため終日・全便運休です。別府駅前発9:00・12:15・15:45と、由布院駅前バスセンター発10:40・14:20・17:05が対象です。この告知は12月3日以外の運休を示すものではありません。",
      "effective_from": "2026-12-03",
      "effective_until": "2026-12-03",
      "source_url": "https://kamenoibus.com/archive/3728.html",
      "source_list_url": "https://kamenoibus.com/archive/category/information",
      "source_listed_date": "2026-11-04",
      "source_time_note": "一覧の掲載日は2026年11月4日です。2026年12月3日朝に原文を再確認し、日時は2026年12月3日（木）、運休便は全便のままでした。発表時刻の表示はなく、時刻は補っていません。",
      "relevance_source_url": "https://kamenoibus.com/archive/3690.html",
      "relevance": "同じ事業者の告知では、2026年10月7日から12月13日のゆのかぜは別府–湯布院コースです。"
    }
  ],
  "upcoming_relevant_notices": [
    {
      "id": "kamenoi-yunokaze-winter-beppu-loop-20261214",
      "route": "ゆのかぜ（別府–湯布院コース）",
      "operator": "亀の井バス",
      "type": "planned_course_change",
      "summary": "ゆのかぜは2026年12月14日から2027年3月19日の冬季、「別府周遊コース」を運行します。この期間は別府－湯布院コースは運行しません。一部運休日があります。運休日の日付一覧はこの告知にはありません。",
      "effective_from": "2026-12-14",
      "effective_until": "2027-03-19",
      "source_url": "https://kamenoibus.com/archive/3793.html",
      "source_list_url": "https://kamenoibus.com/archive/category/information",
      "source_listed_date": "2026-11-14",
      "source_time_note": "一覧の掲載日は2026年11月14日です。記事に「2026年11月14日 更新」とあり、2026年12月3日朝に原文を再確認しました。運行期間、別府－湯布院コースを運行しないこと、一部運休日あり、という記載は同じでした。別件の2026年11月30日更新（https://kamenoibus.com/archive/3817.html）は、12月31日の別府周遊コースで道の駅たのうららの休憩がトイレのみになる注記です。別府－湯布院コースの再開でも、由布院駅前の追加運休でもありません。発表時刻の表示はなく、時刻は補っていません。",
      "relevance": "告知が、冬季期間中は別府－湯布院コースを運行しないと明示しています。"
    }
  ],
  "source_status": [
    {
      "name": "九州のりものinfo.com",
      "url": "http://www.norimono-info.com/",
      "status": "unavailable",
      "reason": "2026年12月3日朝の確認ではHTTP 503でした。休止を伝えたJR九州バスの告知URLはこの確認では403で、本文は再読できていません。この確認では通常運行の根拠にしていません。",
      "notice_url": "https://www.jrkbus.co.jp/news/detail/399",
      "notice_date": "2026-10-23"
    },
    {
      "name": "JR九州運行情報",
      "url": "https://www.jrkyushu.co.jp/trains/info/",
      "status": "unverified",
      "reason": "2026年12月3日朝も、運行情報のトップと大分エリアはメンテナンス表示だけでした。久大本線・ゆふ・ゆふいんの森の現在の運行は未確認です。サイトが止まっているとも、遅れがないとも断定していません。"
    },
    {
      "name": "亀の井バスお知らせ",
      "url": "https://kamenoibus.com/archive/category/information",
      "status": "partial_notices_reviewed",
      "reason": "2026年12月3日朝に、お知らせ一覧と運行状況アーカイブを確認しました。運行状況の最新掲載は2026年10月24日更新のページで、12月3日の点検運休の告知を取り消す文はありません。各ページの見出しにある運行情報の文言は、10月24日のページを指すもので、この朝の実走確認ではありません。36番・37番などの今の遅れや運休をすべて見たという意味ではありません。"
    },
    {
      "name": "ゆふいん号（西鉄・日田バス・亀の井バス）",
      "url": "https://www.nishitetsu.jp/bus/highwaybus/rosen/yufuin/",
      "status": "route_identity_verified_live_status_unverified",
      "reason": "日田バスの湯布院行は2025年4月1日改正のままで、天神発の時刻は保存済みの一覧と一致しました。西鉄の路線ページに新しい改正告知は見当たりませんでした。この確認では現在の遅延・運休は未確認です。"
    },
    {
      "name": "九州横断バス（九州産交バス）",
      "url": "https://www.kyusanko.co.jp/sankobus/kyushu_odan/",
      "status": "live_status_unverified",
      "reason": "2026年11月25日の年末年始PDFは、12月29日から1月3日の九州横断バスを通常運行としています。12月3日の時刻変更ではありません。現在の運行は未確認です。"
    },
    {
      "name": "湯布院ライナー（大分交通）",
      "url": "https://www.oitakotsu.co.jp/bus/airport/disp.php?rosen=03&shubetu=2&period=20261201_20270104",
      "status": "live_status_unverified",
      "reason": "12月1日から1月4日のページは、空港発10:05・11:50・14:05・16:05・17:35、由布院着11:00・12:45・15:00・17:00・18:30のままでした。現在の運行は未確認です。"
    }
  ]
};
