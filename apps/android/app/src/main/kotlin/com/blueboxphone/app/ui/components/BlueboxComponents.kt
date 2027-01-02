package com.blueboxphone.app.ui.components

import androidx.compose.animation.core.LinearOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.blueboxphone.app.ui.theme.BlueboxColors

enum class BlueboxButtonKind {
    ELECTRIC_BLUE,
    HANGUP_RED,
    CREAM,
    OBSIDIAN_OUTLINE,
}

/**
 * Dark Bluebox liquid-glass card with layered vertical obsidian depth
 * and a delicate top specular rim stroke.
 */
@Composable
fun BlueboxCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = RoundedCornerShape(22.dp)
    val cardGradient = Brush.verticalGradient(
        colors = listOf(
            Color(0xFF251E19),
            BlueboxColors.ObsidianCard,
            BlueboxColors.ObsidianCardBottom,
        ),
    )
    val borderBrush = Brush.verticalGradient(
        colors = listOf(
            BlueboxColors.HairlineStrong,
            BlueboxColors.Hairline,
            Color(0x10F4EAD5),
        ),
    )

    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(cardGradient)
            .border(width = 1.dp, brush = borderBrush, shape = shape)
            .padding(18.dp),
        content = content,
    )
}

@Composable
fun BlueboxActionButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: BlueboxButtonKind = BlueboxButtonKind.ELECTRIC_BLUE,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    loading: Boolean = false,
) {
    val shape = RoundedCornerShape(16.dp)
    val isClickable = enabled && !loading
    val contentColor = when (kind) {
        BlueboxButtonKind.ELECTRIC_BLUE, BlueboxButtonKind.HANGUP_RED -> Color.White
        BlueboxButtonKind.CREAM -> BlueboxColors.Obsidian
        BlueboxButtonKind.OBSIDIAN_OUTLINE -> BlueboxColors.Cream
    }
    val bgModifier = when (kind) {
        BlueboxButtonKind.ELECTRIC_BLUE -> Modifier.background(
            Brush.verticalGradient(listOf(BlueboxColors.ElectricBlueGlow, BlueboxColors.ElectricBlue)),
            shape,
        )
        BlueboxButtonKind.HANGUP_RED -> Modifier.background(BlueboxColors.HangupRed, shape)
        BlueboxButtonKind.CREAM -> Modifier.background(BlueboxColors.Cream, shape)
        BlueboxButtonKind.OBSIDIAN_OUTLINE -> Modifier
            .background(BlueboxColors.ObsidianElevated, shape)
            .border(1.dp, BlueboxColors.HairlineStrong, shape)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .alpha(if (enabled) 1f else 0.42f)
            .clip(shape)
            .then(bgModifier)
            .clickable(enabled = isClickable, onClick = onClick)
            .padding(horizontal = 18.dp, vertical = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (loading) {
            CircularProgressIndicator(
                modifier = Modifier.size(20.dp),
                color = contentColor,
                strokeWidth = 2.2.dp,
            )
        } else {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                if (icon != null) {
                    Icon(
                        imageVector = icon,
                        contentDescription = null,
                        tint = contentColor,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                }
                Text(
                    text = text,
                    color = contentColor,
                    fontSize = 15.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}

/**
 * Real Bluebox logo: blue rounded square with a 3x3 grid of 9 dots
 * matching `BlueboxMark` in `apps/console/src/components/shared.tsx`.
 */
@Composable
fun BlueboxMark(
    modifier: Modifier = Modifier,
    size: Dp = 48.dp,
) {
    androidx.compose.foundation.Canvas(modifier = modifier.size(size)) {
        val unit = this.size.minDimension / 32f
        val corner = 8f * unit
        drawRoundRect(
            color = BlueboxColors.ElectricBlue,
            topLeft = androidx.compose.ui.geometry.Offset(2f * unit, 2f * unit),
            size = androidx.compose.ui.geometry.Size(28f * unit, 28f * unit),
            cornerRadius = androidx.compose.ui.geometry.CornerRadius(corner, corner),
        )
        val radius = 1.9f * unit
        val coords = floatArrayOf(10f, 16f, 22f)
        for (cy in coords) {
            for (cx in coords) {
                drawCircle(
                    color = Color.White,
                    radius = radius,
                    center = androidx.compose.ui.geometry.Offset(cx * unit, cy * unit),
                )
            }
        }
    }
}

@Composable
fun LivePulseDot(
    color: Color,
    modifier: Modifier = Modifier,
) {
    val transition = rememberInfiniteTransition(label = "pulse")
    val scale by transition.animateFloat(
        initialValue = 0.85f,
        targetValue = 1.6f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1350, easing = LinearOutSlowInEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "pulse_scale",
    )
    val alpha by transition.animateFloat(
        initialValue = 0.75f,
        targetValue = 0f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1350, easing = LinearOutSlowInEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "pulse_alpha",
    )
    Box(
        modifier = modifier.size(14.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(12.dp)
                .scale(scale)
                .alpha(alpha)
                .clip(CircleShape)
                .background(color),
        )
        Box(
            modifier = Modifier
                .size(7.5.dp)
                .clip(CircleShape)
                .background(color),
        )
    }
}

@Composable
fun BlueboxTextField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else 6,
    textStyle: TextStyle = LocalTextStyle.current.copy(color = BlueboxColors.Cream, fontSize = 15.5.sp),
    borderColor: Color = BlueboxColors.HairlineStrong,
    focusedBorderColor: Color = BlueboxColors.ElectricBlueGlow,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    leadingIcon: @Composable (() -> Unit)? = null,
    trailingIcon: @Composable (() -> Unit)? = null,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.fillMaxWidth(),
        placeholder = {
            Text(
                text = placeholder,
                color = BlueboxColors.CreamFaint,
                fontSize = textStyle.fontSize,
            )
        },
        textStyle = textStyle,
        singleLine = singleLine,
        minLines = minLines,
        maxLines = maxLines,
        keyboardOptions = keyboardOptions,
        visualTransformation = visualTransformation,
        leadingIcon = leadingIcon,
        trailingIcon = trailingIcon,
        shape = RoundedCornerShape(14.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedTextColor = BlueboxColors.Cream,
            unfocusedTextColor = BlueboxColors.Cream,
            cursorColor = BlueboxColors.ElectricBlueGlow,
            focusedContainerColor = BlueboxColors.ObsidianInput,
            unfocusedContainerColor = BlueboxColors.ObsidianInput,
            focusedBorderColor = focusedBorderColor,
            unfocusedBorderColor = borderColor,
        ),
    )
}

@Composable
fun BlueboxPill(
    text: String,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    tint: Color = BlueboxColors.Cream,
    iconTint: Color = tint,
    backgroundColor: Color = BlueboxColors.ObsidianCard,
    borderColor: Color? = BlueboxColors.Hairline,
) {
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = backgroundColor,
        border = borderColor?.let { BorderStroke(1.dp, it) },
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier.size(13.dp),
                )
            }
            Text(
                text = text,
                color = tint,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
        }
    }
}
