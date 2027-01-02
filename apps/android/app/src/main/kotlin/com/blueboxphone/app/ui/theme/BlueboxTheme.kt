package com.blueboxphone.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * Exact Bluebox visual brand palette:
 * - `#0F0C0A` obsidian canvas
 * - `#F4EAD5` warm cream ink
 * - `#1450F0` electric Bluebox blue
 * - `#D3271A` hangup red
 * - `#FF9A1F` caller amber
 */
object BlueboxColors {
    val Obsidian = Color(0xFF0F0C0A)
    val ObsidianElevated = Color(0xFF181310)
    val ObsidianCard = Color(0xFF1F1915)
    val ObsidianCardBottom = Color(0xFF16110E)
    val ObsidianInput = Color(0xFF14100D)

    val GlassSpecularTop = Color(0x16F4EAD5)
    val Hairline = Color(0x21F4EAD5)
    val HairlineStrong = Color(0x38F4EAD5)

    val Cream = Color(0xFFF4EAD5)
    val CreamMuted = Color(0xADF4EAD5)
    val CreamFaint = Color(0x6BF4EAD5)

    val ElectricBlue = Color(0xFF1450F0)
    val ElectricBlueSoft = Color(0x2E1450F0)
    val ElectricBlueGlow = Color(0xFF3D73FF)

    val HangupRed = Color(0xFFD3271A)
    val HangupRedSoft = Color(0x2ED3271A)

    val CallerAmber = Color(0xFFFF9A1F)
    val CallerAmberSoft = Color(0x29FF9A1F)

    val VerifiedGreen = Color(0xFF22C55E)
    val VerifiedGreenSoft = Color(0x2922C55E)
}

private val BlueboxDarkColorScheme = darkColorScheme(
    primary = BlueboxColors.ElectricBlue,
    onPrimary = Color.White,
    primaryContainer = BlueboxColors.ElectricBlueSoft,
    onPrimaryContainer = BlueboxColors.Cream,
    secondary = BlueboxColors.CallerAmber,
    onSecondary = BlueboxColors.Obsidian,
    secondaryContainer = BlueboxColors.CallerAmberSoft,
    onSecondaryContainer = BlueboxColors.Cream,
    tertiary = BlueboxColors.VerifiedGreen,
    onTertiary = BlueboxColors.Obsidian,
    background = BlueboxColors.Obsidian,
    onBackground = BlueboxColors.Cream,
    surface = BlueboxColors.ObsidianCard,
    onSurface = BlueboxColors.Cream,
    surfaceVariant = BlueboxColors.ObsidianElevated,
    onSurfaceVariant = BlueboxColors.CreamMuted,
    outline = BlueboxColors.HairlineStrong,
    outlineVariant = BlueboxColors.Hairline,
    error = BlueboxColors.HangupRed,
    onError = Color.White,
)

private val BlueboxTypography = Typography(
    headlineLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 30.sp,
        lineHeight = 36.sp,
        letterSpacing = (-0.4).sp,
        color = BlueboxColors.Cream,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 24.sp,
        lineHeight = 30.sp,
        letterSpacing = (-0.2).sp,
        color = BlueboxColors.Cream,
    ),
    titleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 20.sp,
        lineHeight = 26.sp,
        color = BlueboxColors.Cream,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        lineHeight = 22.sp,
        color = BlueboxColors.Cream,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 15.5.sp,
        lineHeight = 22.sp,
        color = BlueboxColors.Cream,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 20.sp,
        color = BlueboxColors.CreamMuted,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp,
        lineHeight = 18.sp,
        color = BlueboxColors.Cream,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold,
        fontSize = 11.sp,
        lineHeight = 14.sp,
        letterSpacing = 0.8.sp,
        color = BlueboxColors.CreamFaint,
    ),
)

private val BlueboxShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
)

@Composable
fun BlueboxTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = BlueboxDarkColorScheme,
        typography = BlueboxTypography,
        shapes = BlueboxShapes,
        content = content,
    )
}
