package dev.hootcode.mobile.chat

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.hootcode.mobile.theme.LocalHootColors
import dev.hootcode.mobile.theme.Spinner
import dev.hootcode.mobile.theme.rememberElapsed
import dev.hootcode.mobile.uniffi.HootEngine
import dev.hootcode.mobile.uniffi.UiActivity

/** The footer at the end of the conversation: what the agent is at, with how long its turn takes. */
@Composable
fun ActivityRow(activity: UiActivity, engine: HootEngine) {
    val colors = LocalHootColors.current
    when (activity) {
        UiActivity.None -> {}
        is UiActivity.Ended -> Row(
            modifier = Modifier.heightIn(min = 24.dp).padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(activity.text, color = colors.muted, fontSize = 12.5.sp)
        }
        is UiActivity.Doing -> {
            val elapsed = rememberElapsed(activity.timeMs, activity.timeSince, inTenths = false)
            val prefix = if (activity.known) "${engine.durationText(elapsed)} · " else ""
            Row(
                modifier = Modifier.heightIn(min = 24.dp).padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                if (activity.spinner) Spinner(11.dp, colors.muted)
                Text(
                    text = prefix + activity.text,
                    color = if (activity.waiting) colors.amber else colors.muted,
                    fontSize = 12.5.sp,
                )
            }
        }
    }
}
