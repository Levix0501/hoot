import SwiftUI

private struct Picked {
    var labels: [String]
    var own: String
}

private struct QProgress {
    var given: [Picked]
    var at: Int
}

private let nothingPicked = Picked(labels: [], own: "")

private func pickedIn(_ question: UiAskedQuestion, _ answer: String) -> Picked {
    var labels: [String] = []
    var own = answer
    for option in question.options {
        let label = option.label
        if own == label {
            labels.append(label)
            own = ""
        } else if question.several, own.hasPrefix(label + ", ") {
            labels.append(label)
            own = String(own.dropFirst(label.count + 2))
        }
    }
    return Picked(labels: labels, own: own)
}

private func answerText(_ question: UiAskedQuestion, _ picked: Picked) -> String {
    var out: [String] = question.options
        .filter { picked.labels.contains($0.label) }
        .map(\.label)
    let own = picked.own.trimmingCharacters(in: .whitespacesAndNewlines)
    if !own.isEmpty {
        out.append(own)
    }
    return out.joined(separator: ", ")
}

/// What the agent asks the user, as a card: the questions while asked, and a summary once answered.
struct QuestionsCard: View {
    let card: UiQuestionsCard
    let computerId: String
    let sessionId: String
    @Environment(HootStore.self) private var store
    @State private var progress: QProgress
    @State private var said: [String]?
    @State private var expanded: [Int: Bool] = [:]

    init(card: UiQuestionsCard, computerId: String, sessionId: String) {
        self.card = card
        self.computerId = computerId
        self.sessionId = sessionId
        let given = card.questions.map { question -> Picked in
            if let current = question.current {
                return Picked(labels: [current], own: "")
            }
            return nothingPicked
        }
        _progress = State(initialValue: QProgress(given: given, at: 0))
    }

    private var questions: [UiAskedQuestion] {
        card.questions
    }

    private var isSingle: Bool {
        questions.count == 1
    }

    private var told: [String]? {
        card.answers ?? said
    }

    private var isAsked: Bool {
        card.asking && told == nil && !card.over
    }

    private var currentAnswers: [String] {
        questions.enumerated().map { index, question in
            let picked = progress.given.indices.contains(index) ? progress.given[index] : nothingPicked
            return answerText(question, picked)
        }
    }

    private var isAnswered: Bool {
        currentAnswers.contains { !$0.isEmpty }
    }

    private func offeredText(_ question: UiAskedQuestion, _ label: String) -> String {
        question.options.first(where: { $0.label == label })?.shownLabel ?? label
    }

    private func wordsOf(_ question: UiAskedQuestion, _ answer: String) -> String {
        let picked = pickedIn(question, answer)
        let saidLabels = picked.labels.map { offeredText(question, $0) }
        let parts = (saidLabels + [picked.own]).filter { !$0.isEmpty }
        let joined = parts.joined(separator: store.t("chatView.betweenNames"))
        return joined.isEmpty ? store.t("chatView.unanswered") : joined
    }

    private func nextOf(_ progress: QProgress) -> Int {
        let answers = questions.enumerated().map { index, question in
            answerText(question, progress.given.indices.contains(index) ? progress.given[index] : nothingPicked)
        }
        for (index, answer) in answers.enumerated() where index > progress.at && answer.isEmpty {
            return index
        }
        return questions.count
    }

    private func picked(_ current: QProgress, label: String) -> QProgress {
        guard questions.indices.contains(current.at) else { return current }
        let several = questions[current.at].several
        var next = current
        let before = next.given[current.at]
        let labels: [String]
        if !several {
            labels = [label]
        } else if before.labels.contains(label) {
            labels = before.labels.filter { $0 != label }
        } else {
            labels = before.labels + [label]
        }
        next.given[current.at] = Picked(labels: labels, own: several ? before.own : "")
        return next
    }

    private func written(_ current: QProgress, own: String) -> QProgress {
        guard questions.indices.contains(current.at) else { return current }
        let several = questions[current.at].several
        var next = current
        let before = next.given[current.at]
        next.given[current.at] = Picked(
            labels: several || own.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? before.labels : [],
            own: own
        )
        return next
    }

    private func onAnswer(_ given: [String]?) {
        guard let askId = card.askId else { return }
        guard let given else {
            store.engine.answerAsk(
                computerId: computerId,
                sessionId: sessionId,
                askId: askId,
                answer: UiAnswer(allow: false, always: nil, answers: [:], mode: nil)
            )
            return
        }
        var answers: [String: String] = [:]
        for (index, question) in questions.enumerated() where given.indices.contains(index) {
            let value = given[index]
            if !value.isEmpty {
                answers[question.question] = value
            }
        }
        if answers.isEmpty {
            store.engine.answerAsk(
                computerId: computerId,
                sessionId: sessionId,
                askId: askId,
                answer: UiAnswer(allow: false, always: nil, answers: [:], mode: nil)
            )
        } else {
            store.engine.answerAsk(
                computerId: computerId,
                sessionId: sessionId,
                askId: askId,
                answer: UiAnswer(allow: true, always: nil, answers: answers, mode: nil)
            )
        }
    }

    private func finish(_ all: [String]?) {
        guard isAsked else { return }
        said = all ?? questions.map { _ in "" }
        onAnswer(all)
    }

    private func choose(_ label: String) {
        guard questions.indices.contains(progress.at) else { return }
        let question = questions[progress.at]
        let next = picked(progress, label: label)
        if !question.several {
            if isSingle {
                progress = next
                finish(currentAnswersOf(next))
            } else {
                var advanced = next
                advanced.at = nextOf(next)
                progress = advanced
            }
        } else {
            progress = next
        }
    }

    private func currentAnswersOf(_ value: QProgress) -> [String] {
        questions.enumerated().map { index, question in
            answerText(question, value.given.indices.contains(index) ? value.given[index] : nothingPicked)
        }
    }

    private func goOn() {
        guard questions.indices.contains(progress.at) else { return }
        if !isSingle {
            progress.at = nextOf(progress)
        } else if isAnswered {
            finish(currentAnswers)
        }
    }

    var body: some View {
        if !isAsked {
            if !card.passes {
                answeredView
            }
        } else {
            askingView
        }
    }

    private var answeredView: some View {
        VStack(spacing: 0) {
            ForEach(Array(questions.enumerated()), id: \.offset) { index, question in
                AnsweredQuestionRow(
                    question: question,
                    answer: (told ?? [])[safe: index] ?? "",
                    expanded: expanded[index] == true,
                    words: wordsOf(question, (told ?? [])[safe: index] ?? ""),
                    first: index == 0,
                    offered: { label in offeredText(question, label) },
                    onToggle: { expanded[index] = !(expanded[index] ?? false) }
                )
            }
        }
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }

    private var askingView: some View {
        let at = progress.at
        let question: UiAskedQuestion? = questions.indices.contains(at) ? questions[at] : nil
        let own = questions.indices.contains(at) ? progress.given[at].own : ""
        let labels = questions.indices.contains(at) ? progress.given[at].labels : []
        let showGoOn = question != nil && ((question?.several ?? false) || !own.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        let isLast = question == nil || isSingle
        let canGoOn = !isLast || isAnswered
        return VStack(alignment: .leading, spacing: 0) {
            if !isSingle {
                tabsRow
            }
            if let question {
                VStack(alignment: .leading, spacing: 0) {
                    MarkdownView(blocks: question.blocks)
                        .padding(.horizontal, 14)
                        .padding(.top, 12)
                        .padding(.bottom, 6)
                        .padding(.trailing, isSingle ? 36 : 0)
                    optionsView(question, labels: labels, own: own)
                    if showGoOn {
                        footer(
                            label: store.t(isLast ? "chatView.submit" : "chatView.nextQuestion"),
                            enabled: canGoOn,
                            action: goOn
                        )
                    }
                }
            } else {
                reviewView
            }
        }
        .background(Theme.card)
        .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
        .overlay(alignment: .topTrailing) {
            Button {
                finish(nil)
            } label: {
                IconView(name: "x", size: 18, color: Theme.muted)
                    .frame(width: 30, height: 30)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(.top, isSingle ? 10 : 7)
            .padding(.trailing, 8)
        }
    }

    private var tabsRow: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                ForEach(0...questions.count, id: \.self) { index in
                    let active = index == progress.at
                    let title = index < questions.count ? questions[index].title : store.t("chatView.submit")
                    let answered = index < questions.count && !(currentAnswers[safe: index] ?? "").isEmpty
                    Button {
                        progress.at = index
                    } label: {
                        VStack(spacing: 0) {
                            HStack(spacing: 4) {
                                Text(title)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(active ? Theme.foreground : Theme.muted)
                                    .lineLimit(1)
                                    .frame(maxWidth: 140)
                                if answered {
                                    IconView(name: "check", size: 12, color: Theme.emerald)
                                }
                            }
                            .frame(height: 37, alignment: .center)
                            if active {
                                Rectangle().fill(Theme.primary).frame(height: 2).clipShape(Capsule())
                            }
                        }
                        .padding(.horizontal, 8)
                        .frame(height: 40)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.leading, 8)
            .padding(.trailing, 44)
        }
        .overlay(alignment: .bottom) {
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
        }
    }

    private func previewIndex(_ question: UiAskedQuestion, labels: [String]) -> Int {
        if let picked = question.options.firstIndex(where: { $0.preview != nil && labels.contains($0.label) }) {
            return picked
        }
        return question.options.firstIndex(where: { $0.preview != nil }) ?? -1
    }

    private func optionsView(_ question: UiAskedQuestion, labels: [String], own: String) -> some View {
        let previewAt = previewIndex(question, labels: labels)
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(question.options.enumerated()), id: \.offset) { _, option in
                let selected = labels.contains(option.label)
                Button {
                    choose(option.label)
                } label: {
                    HStack(alignment: .top, spacing: 10) {
                        Indicator(selected: selected, several: question.several)
                            .frame(width: 20, alignment: .center)
                            .padding(.top, 1)
                        VStack(alignment: .leading, spacing: 2) {
                            OptionLabel(option: option, store: store)
                            if !option.description.isEmpty {
                                Text(option.description)
                                    .font(.system(size: 12))
                                    .lineSpacing(3)
                                    .foregroundStyle(Theme.muted)
                                    .multilineTextAlignment(.leading)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 9)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressableStyle(background: Theme.accent, radius: 10))
            }
            if previewAt != -1, let preview = question.options[previewAt].preview {
                QuestionPreviewView(preview: preview)
                    .padding(.horizontal, 8)
                    .padding(.top, 4)
                    .padding(.bottom, 6)
            }
            if question.current == nil {
                TextField(
                    "",
                    text: Binding(
                        get: { own },
                        set: { progress = written(progress, own: $0) }
                    ),
                    prompt: Text(store.t("chatView.ownAnswer")).foregroundStyle(Theme.muted),
                    axis: .vertical
                )
                .font(.system(size: 14))
                .lineSpacing(4)
                .foregroundStyle(Theme.foreground)
                .lineLimit(1...4)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .overlay(alignment: .top) {
                    Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
                }
            }
        }
        .padding(.horizontal, 6)
        .padding(.bottom, 6)
    }

    private var reviewView: some View {
        let canGoOn = isSingle || isAnswered
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(questions.enumerated()), id: \.offset) { index, question in
                HStack(alignment: .top, spacing: 12) {
                    Text(question.title)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                        .frame(width: 110, alignment: .leading)
                    let answer = currentAnswers[safe: index] ?? ""
                    Text(wordsOf(question, answer))
                        .font(.system(size: 13))
                        .lineSpacing(3)
                        .foregroundStyle(answer.isEmpty ? Theme.muted : Theme.foreground)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
            }
            HStack(spacing: 8) {
                Button {
                    finish(nil)
                } label: {
                    Text(store.t("common.cancel"))
                        .font(.system(size: 14))
                        .foregroundStyle(Theme.foreground)
                        .frame(height: 34)
                        .padding(.horizontal, 12)
                }
                .buttonStyle(PressableStyle(background: Theme.accent))
                Spacer(minLength: 0)
                Button {
                    if canGoOn { finish(currentAnswers) }
                } label: {
                    Text(store.t("chatView.submit"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(Theme.primaryForeground)
                        .frame(height: 34)
                        .padding(.horizontal, 16)
                        .background(Theme.primary, in: Capsule())
                }
                .buttonStyle(PressableStyle(opacity: 0.85))
                .disabled(!canGoOn)
                .opacity(!canGoOn ? 0.4 : 1)
            }
            .padding(.horizontal, 12)
            .padding(.top, 8)
            .padding(.bottom, 4)
        }
        .padding(.top, 6)
        .padding(.bottom, 4)
    }

    private func footer(label: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        HStack {
            Spacer()
            Button {
                if enabled { action() }
            } label: {
                Text(label)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(Theme.primaryForeground)
                    .frame(height: 34)
                    .padding(.horizontal, 16)
                    .background(Theme.primary, in: Capsule())
            }
            .buttonStyle(PressableStyle(opacity: 0.85))
            .disabled(!enabled)
            .opacity(!enabled ? 0.4 : 1)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .overlay(alignment: .top) {
            Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
        }
    }
}

private struct OptionLabel: View {
    let option: UiQuestionOption
    let store: HootStore

    var body: some View {
        HStack(spacing: 6) {
            Text(option.shownLabel)
                .font(.system(size: 14))
                .foregroundStyle(Theme.foreground)
            if option.isRecommended {
                Text(store.t("chatView.recommended"))
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 1)
                    .background(Theme.accent)
                    .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
            }
        }
    }
}

private struct Indicator: View {
    let selected: Bool
    let several: Bool

    var body: some View {
        if several {
            ZStack {
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(selected ? Theme.primary : Color.clear)
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .strokeBorder(selected ? Theme.primary : Theme.border, lineWidth: 1.5)
                if selected {
                    Text("✓")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(Theme.primaryForeground)
                }
            }
            .frame(width: 18, height: 18)
        } else {
            ZStack {
                Circle().strokeBorder(selected ? Theme.primary : Theme.border, lineWidth: 2)
                if selected {
                    Circle().fill(Theme.primary).frame(width: 8, height: 8)
                }
            }
            .frame(width: 18, height: 18)
        }
    }
}

private struct QuestionPreviewView: View {
    let preview: UiPreview

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if !preview.lang.isEmpty {
                Text(preview.lang.uppercased())
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(Theme.muted)
            }
            ScrollView(.horizontal, showsIndicators: false) {
                ScrollView(.vertical, showsIndicators: false) {
                    Text(preview.code)
                        .font(Theme.mono(12.5))
                        .lineSpacing(4)
                        .foregroundStyle(Theme.foreground)
                        .textSelection(.enabled)
                }
                .frame(maxHeight: 180, alignment: .top)
            }
        }
        .padding(8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.codeBg)
        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .strokeBorder(Theme.border, lineWidth: 1 / UIScreen.main.scale)
        )
    }
}

private struct AnsweredQuestionRow: View {
    @Environment(HootStore.self) private var store
    let question: UiAskedQuestion
    let answer: String
    let expanded: Bool
    let words: String
    let first: Bool
    let offered: (String) -> String
    let onToggle: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if !first {
                Rectangle().fill(Theme.border).frame(height: 1 / UIScreen.main.scale)
            }
            Button(action: onToggle) {
                HStack(spacing: 8) {
                    let isAnswered = !answer.isEmpty
                    IconView(
                        name: isAnswered ? "circle-check" : "question",
                        size: 15,
                        color: isAnswered ? Theme.emerald : Theme.muted
                    )
                    Text(question.title)
                        .font(.system(size: 13))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(1)
                        .frame(maxWidth: 130, alignment: .leading)
                    Text(words)
                        .font(.system(size: 13))
                        .foregroundStyle(isAnswered ? Theme.foreground : Theme.muted)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    IconView(name: expanded ? "chevron-up" : "chevron-down", size: 13, color: Theme.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 11)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if expanded {
                VStack(alignment: .leading, spacing: 8) {
                    if question.showHeader {
                        MarkdownView(blocks: question.blocks)
                    }
                    let picked = pickedIn(question, answer)
                    ForEach(Array(question.options.enumerated()), id: \.offset) { _, option in
                        let isPicked = picked.labels.contains(option.label)
                        HStack(alignment: .top, spacing: 8) {
                            Group {
                                if isPicked {
                                    IconView(name: "check", size: 13, color: Theme.emerald)
                                } else {
                                    Circle()
                                        .strokeBorder(Theme.border, lineWidth: 1.5)
                                        .frame(width: 10, height: 10)
                                }
                            }
                            .frame(width: 18, height: 18, alignment: .center)
                            .padding(.top, 2)
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(option.shownLabel)
                                        .font(.system(size: 14))
                                        .foregroundStyle(Theme.foreground)
                                    if option.isRecommended {
                                        Text(store.t("chatView.recommended"))
                                            .font(.system(size: 11, weight: .medium))
                                            .foregroundStyle(Theme.muted)
                                            .padding(.horizontal, 5)
                                            .padding(.vertical, 1)
                                            .background(Theme.accent)
                                            .clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous))
                                    }
                                }
                                if !option.description.isEmpty {
                                    Text(option.description)
                                        .font(.system(size: 12))
                                        .lineSpacing(3)
                                        .foregroundStyle(Theme.muted)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .opacity(isPicked ? 1 : 0.55)
                    }
                    if !picked.own.isEmpty {
                        HStack(alignment: .top, spacing: 8) {
                            IconView(name: "pencil", size: 13, color: Theme.emerald)
                                .frame(width: 18, alignment: .center)
                                .padding(.top, 2)
                            Text(picked.own)
                                .font(.system(size: 14))
                                .foregroundStyle(Theme.foreground)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
                .padding(.horizontal, 14)
                .padding(.bottom, 12)
                .padding(.leading, 0)
            }
        }
    }
}
