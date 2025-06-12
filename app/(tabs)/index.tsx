import { Image } from "expo-image";
import {
  Platform,
  StyleSheet,
  TextInput,
  View,
  Alert,
  ScrollView,
  TouchableOpacity,
  Text,
} from "react-native";
import React, { useEffect, useState, useCallback } from "react";

// Themed Components (assuming these are part of your project structure)
import { HelloWave } from "@/components/HelloWave";
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";

// Expo Libraries
import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";
import * as Notifications from "expo-notifications";
import { Audio } from "expo-audio";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

// --- Constants -----------------------------------------------------------------
const API_URL = "https://iot-backend-app-mrpw.onrender.com/get";
const BACKGROUND_TASK_NAME = "BACKGROUND_TEMP_CHECK";
const THRESHOLD_STORAGE_KEY = "tempThreshold";
const LAST_ALERT_TIME_KEY = "lastAlertTime";
const ALERT_COOLDOWN = 5 * 60 * 1000; // 5 minutes

// Check if running in Expo Go, which has limitations
const isExpoGo = Constants.executionEnvironment !== "bare";

// --- Background Task Definition (MUST be in the global scope) -----------------
TaskManager.defineTask(BACKGROUND_TASK_NAME, async () => {
  try {
    console.log("🌡️ Running background temperature check...");

    const storedThreshold = await AsyncStorage.getItem(THRESHOLD_STORAGE_KEY);
    const tempThreshold = storedThreshold ? parseFloat(storedThreshold) : 40;

    const lastAlertTime = await AsyncStorage.getItem(LAST_ALERT_TIME_KEY);
    const now = Date.now();

    const response = await fetch(API_URL);
    if (!response.ok) throw new Error("Background fetch failed");

    const data = await response.json();
    if (data?.currentValue) {
      const tempValue = parseFloat(data.currentValue.slice(-5));

      if (
        !isNaN(tempValue) &&
        tempValue > tempThreshold &&
        (!lastAlertTime || parseInt(lastAlertTime, 10) < now - ALERT_COOLDOWN)
      ) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: "🚨 Temperature Alert!",
            body: `Temperature is ${tempValue}°C, exceeding your threshold of ${tempThreshold}°C.`,
            sound: "default",
            priority: Notifications.AndroidNotificationPriority.HIGH,
            vibrate: [0, 250, 250, 250],
          },
          trigger: null,
        });
        await AsyncStorage.setItem(LAST_ALERT_TIME_KEY, now.toString());
        console.log("Background notification sent!");
      }
    }
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch (error) {
    console.error("Background task error:", error);
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

// --- Custom Hooks for Logic Separation ---------------------------------------

/**
 * Manages the temperature threshold state and persistence.
 */
const useThreshold = (defaultThreshold = 40) => {
  const [threshold, setThreshold] = useState<number>(defaultThreshold);
  const [inputValue, setInputValue] = useState<string>(
    String(defaultThreshold),
  );

  useEffect(() => {
    const loadThreshold = async () => {
      try {
        const stored = await AsyncStorage.getItem(THRESHOLD_STORAGE_KEY);
        if (stored) {
          setThreshold(parseFloat(stored));
          setInputValue(stored);
        }
      } catch (error) {
        console.error("Failed to load threshold:", error);
      }
    };
    loadThreshold();
  }, []);

  const saveThreshold = useCallback(async () => {
    const newThreshold = parseFloat(inputValue);
    if (!isNaN(newThreshold)) {
      setThreshold(newThreshold);
      try {
        await AsyncStorage.setItem(THRESHOLD_STORAGE_KEY, inputValue);
        Alert.alert(
          "Threshold Updated",
          `The new threshold is set to ${newThreshold}°C.`,
        );
      } catch (e) {
        Alert.alert("Error", "Failed to save threshold.");
      }
    } else {
      Alert.alert("Invalid Input", "Please enter a valid number.");
    }
  }, [inputValue]);

  return { threshold, inputValue, setInputValue, saveThreshold };
};

/**
 * Manages background task and notification setup.
 */
const useBackgroundSetup = () => {
  const [status, setStatus] = useState<string>("Initializing...");

  useEffect(() => {
    if (isExpoGo) {
      setStatus("Notifications disabled in Expo Go");
      return;
    }

    const setup = async () => {
      const perms = await Notifications.requestPermissionsAsync();
      if (perms.status !== "granted") {
        setStatus("Notification permissions not granted.");
        return;
      }

      const fetchStatus = await BackgroundFetch.getStatusAsync();
      if (fetchStatus === BackgroundFetch.BackgroundFetchStatus.Restricted) {
        setStatus("Background fetch is restricted on this device.");
        return;
      }

      const isRegistered =
        await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK_NAME);
      if (!isRegistered) {
        await BackgroundFetch.registerTaskAsync(BACKGROUND_TASK_NAME, {
          minimumInterval: 15 * 60, // 15 minutes
          stopOnTerminate: false,
          startOnBoot: true,
        });
      }
      setStatus("Background monitoring active");
    };

    setup().catch((err) => {
      console.error("Background setup error:", err);
      setStatus("Setup failed");
    });
  }, []);

  return status;
};

// --- UI Components -------------------------------------------------------------

const SettingsGroup = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <ThemedView style={styles.settingsGroup}>
    <ThemedText type="subtitle" style={styles.groupTitle}>
      {title}
    </ThemedText>
    {children}
  </ThemedView>
);

const StatusIndicator = ({
  text,
  isActive,
}: {
  text: string;
  isActive: boolean;
}) => (
  <View style={styles.statusContainer}>
    <View
      style={[
        styles.statusIndicatorDot,
        { backgroundColor: isActive ? COLORS.success : COLORS.danger },
      ]}
    />
    <ThemedText style={styles.statusText}>{text}</ThemedText>
  </View>
);

const TemperatureWidget = ({
  temperature,
  error,
  threshold,
}: {
  temperature: number | null;
  error: string | null;
  threshold: number;
}) => {
  const isOverThreshold = temperature !== null && temperature > threshold;

  // Define styles based on the state
  const widgetStyle = [
    styles.temperatureWidget,
    isOverThreshold ? styles.widgetAlert : styles.widgetNormal,
  ];

  // Correctly define text colors for each state
  const primaryTextColor = isOverThreshold ? COLORS.textLight : COLORS.primary;
  const secondaryTextColor = isOverThreshold
    ? COLORS.textLight
    : COLORS.textSecondary;
  const subLabelColor = isOverThreshold
    ? COLORS.textLight
    : COLORS.textSecondary;

  const renderContent = () => {
    if (error) {
      return (
        <View style={styles.centeredContent}>
          <ThemedText style={[styles.errorText]}>⚠️ Error: {error}</ThemedText>
        </View>
      );
    }
    if (temperature === null) {
      return (
        <View style={styles.centeredContent}>
          <ThemedText
            style={[styles.tempValue, { color: COLORS.textSecondary }]}
          >
            Loading...
          </ThemedText>
        </View>
      );
    }
    return (
      <>
        <View style={styles.tempReadingContainer}>
          <ThemedText style={[styles.tempIcon, { color: primaryTextColor }]}>
            🌡️
          </ThemedText>
          <ThemedText style={[styles.tempValue, { color: primaryTextColor }]}>
            {temperature.toFixed(1)}°C
          </ThemedText>
        </View>
        <ThemedText style={[styles.tempLabel, { color: secondaryTextColor }]}>
          {isOverThreshold ? "ALERT! HIGH TEMPERATURE" : "Status: Normal"}
        </ThemedText>
        <ThemedText style={[styles.tempSubLabel, { color: subLabelColor }]}>
          Threshold: {threshold}°C
        </ThemedText>
      </>
    );
  };

  return <ThemedView style={widgetStyle}>{renderContent()}</ThemedView>;
};
// --- Main Screen Component ---------------------------------------------------

export default function HomeScreen() {
  const { threshold, inputValue, setInputValue, saveThreshold } =
    useThreshold(40);
  const backgroundStatus = useBackgroundSetup();
  const [temperature, setTemperature] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Foreground temperature fetching and alerting
  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await fetch(API_URL);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (data?.currentValue) {
          const tempValue = parseFloat(data.currentValue.slice(-5));
          if (isNaN(tempValue)) throw new Error("Invalid temp data");
          setTemperature(tempValue);
          setError(null);
        } else {
          throw new Error("Invalid API response");
        }
      } catch (e: any) {
        setError(e.message || "Fetch failed");
      }
    };

    fetchData(); // Initial fetch
    const intervalId = setInterval(fetchData, 5000); // Fetch every 5 seconds
    return () => clearInterval(intervalId);
  }, []);

  const isBackgroundActive = backgroundStatus.includes("active");

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.contentContainer}
    >
      <ThemedView style={styles.header}>
        <ThemedText type="title">Temperature Monitor</ThemedText>
        <HelloWave />
      </ThemedView>

      {/* Live Temperature Display */}
      <SettingsGroup title="Live Temperature 🌡️">
        <TemperatureWidget
          temperature={temperature}
          error={error}
          threshold={threshold}
        />
      </SettingsGroup>

      {/* Temperature Threshold Settings */}
      <SettingsGroup title="Settings 🎯">
        <ThemedText style={styles.inputLabel}>Alert Threshold</ThemedText>
        <View style={styles.thresholdContainer}>
          <TextInput
            style={styles.thresholdInput}
            value={inputValue}
            onChangeText={setInputValue}
            onSubmitEditing={saveThreshold}
            placeholder="e.g., 40"
            keyboardType="numeric"
            returnKeyType="done"
          />
          <Text style={styles.thresholdUnit}>°C</Text>
        </View>
        <TouchableOpacity style={styles.button} onPress={saveThreshold}>
          <Text style={styles.buttonText}>Set Threshold</Text>
        </TouchableOpacity>
      </SettingsGroup>

      {/* Background Monitoring Status */}
      <SettingsGroup title="System Status 📱">
        <StatusIndicator
          text={backgroundStatus}
          isActive={isBackgroundActive}
        />
        {isExpoGo && (
          <ThemedText style={styles.warningText}>
            Create a development build to test notifications.
          </ThemedText>
        )}
      </SettingsGroup>
    </ScrollView>
  );
}

// --- Styles --------------------------------------------------------------------

const COLORS = {
  primary: "#007AFF",
  success: "#34C759",
  danger: "#FF3B30",
  background: "#F2F2F7",
  widgetNormal: "#FFFFFF",
  widgetAlert: "#FF3B30",
  textLight: "#FFFFFF",
  textDark: "#1C1C1E",
  textSecondary: "#8A8A8E",
  border: "#C6C6C8",
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 24,
    backgroundColor: "transparent",
  },
  settingsGroup: {
    backgroundColor: COLORS.widgetNormal,
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 2,
  },
  groupTitle: {
    marginBottom: 12,
    fontWeight: "600",
  },
  // Temperature Widget
  temperatureWidget: {
    borderRadius: 15,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 150,
  },
  widgetNormal: {
    backgroundColor: COLORS.primary,
  },
  widgetAlert: {
    backgroundColor: COLORS.danger,
  },
  tempValue: {
    fontSize: 48,
    fontWeight: "bold",
  },
  tempLabel: {
    fontSize: 16,
    fontWeight: "600",
    marginTop: 4,
  },
  tempSubLabel: {
    fontSize: 14,
    opacity: 0.8,
  },
  // Threshold Input
  inputLabel: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  thresholdContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: COLORS.background,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
  },
  thresholdInput: {
    flex: 1,
    height: 44,
    fontSize: 18,
    color: COLORS.textDark,
  },
  thresholdUnit: {
    fontSize: 18,
    fontWeight: "bold",
    color: COLORS.textSecondary,
  },
  button: {
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 16,
  },
  buttonText: {
    color: COLORS.textLight,
    fontSize: 16,
    fontWeight: "600",
  },
  // Status
  statusContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    backgroundColor: COLORS.background,
    borderRadius: 8,
  },
  statusIndicatorDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  statusText: {
    fontSize: 15,
    flex: 1, // Allow text to wrap
    color: COLORS.textDark,
  },
  warningText: {
    color: COLORS.danger,
    fontStyle: "italic",
    textAlign: "center",
    marginTop: 10,
  },
});
