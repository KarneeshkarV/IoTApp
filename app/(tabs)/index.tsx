import React, { useEffect, useState, useCallback } from "react";
import {
  StyleSheet,
  View,
  TextInput,
  Alert,
  ScrollView,
  TouchableOpacity,
  Text,
} from "react-native";
import { Image } from "expo-image";

// Custom themed components (from your project)
import { HelloWave } from "@/components/HelloWave";
import { ThemedText } from "@/components/ThemedText";
import { ThemedView } from "@/components/ThemedView";

// Expo libraries for background tasks, notifications, and device info
import * as BackgroundFetch from "expo-background-fetch";
import * as TaskManager from "expo-task-manager";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import AsyncStorage from "@react-native-async-storage/async-storage";

// --- 2. Constants --------------------------------------------------------------
const API_URL = "https://iot-backend-app-mrpw.onrender.com/get";
const BACKGROUND_TASK_NAME = "BACKGROUND_TEMP_CHECK";
const THRESHOLD_STORAGE_KEY = "tempThreshold";
const LAST_ALERT_TIME_KEY = "lastAlertTime";
const ALERT_COOLDOWN_PERIOD = 30 * 1000;
// Check if the app is running in Expo Go, which has limitations for background tasks.
const isExpoGo = Constants.executionEnvironment === "standalone";
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true, // This ensures sound plays
    shouldSetBadge: false,
  }),
});
// --- 3. Background Task Definition ---------------------------------------------
/**
 * This task runs in the background to check the temperature periodically.
 * NOTE: This MUST be defined in the global scope (outside of any component).
 */
TaskManager.defineTask(BACKGROUND_TASK_NAME, async () => {
  try {
    console.log("🌡️ Running background temperature check...");

    // Retrieve the user-set temperature threshold from storage
    const storedThreshold = await AsyncStorage.getItem(THRESHOLD_STORAGE_KEY);
    const tempThreshold = storedThreshold ? parseFloat(storedThreshold) : 40; // Default to 40°C

    // Check the last time a notification was sent to avoid spamming the user
    const lastAlertTime = await AsyncStorage.getItem(LAST_ALERT_TIME_KEY);
    const now = Date.now();

    // Fetch the latest temperature data from the API
    const response = await fetch(API_URL);
    if (!response.ok) {
      throw new Error("Background fetch failed: Server returned an error.");
    }

    const data = await response.json();

    // Check if the data and temperature value exist
    if (data?.currentValue) {
      const tempValue = parseFloat(data.currentValue.slice(-5));

      // Conditions for sending a notification:
      // 1. Temperature is a valid number.
      // 2. Temperature is above the user's threshold.
      // 3. The cooldown period has passed since the last alert.
      if (
        !isNaN(tempValue) &&
        tempValue > tempThreshold &&
        (!lastAlertTime ||
          now - parseInt(lastAlertTime, 10) > ALERT_COOLDOWN_PERIOD)
      ) {
        // Schedule a push notification to be sent immediately
        await Notifications.scheduleNotificationAsync({
          content: {
            title: "🚨 Temperature Alert!",
            body: `The current temperature is ${tempValue}°C, which is above your ${tempThreshold}°C threshold.`,
            sound: "default",
            priority: Notifications.AndroidNotificationPriority.HIGH,
            vibrate: [0, 250, 250, 250], // Vibration pattern
          },
          trigger: null, // Send immediately
        });

        // Save the timestamp of this alert to enforce the cooldown
        await AsyncStorage.setItem(LAST_ALERT_TIME_KEY, now.toString());
        console.log("✅ Background notification sent successfully!");
      }
    }
    // Inform the OS that new data was fetched
    return BackgroundFetch.BackgroundFetchResult.NewData;
  } catch (error) {
    console.error("❌ Background task error:", error);
    // Inform the OS that the task failed
    return BackgroundFetch.BackgroundFetchResult.Failed;
  }
});

// --- 4. Custom Hooks (Logic Separation) ----------------------------------------
/**
 * A custom hook to manage the temperature threshold.
 * It handles loading, saving, and updating the threshold value in both state and local storage.
 * @param {number} defaultThreshold - The default value if none is stored.
 * @returns An object with threshold state and functions.
 */
const useThreshold = (defaultThreshold = 40) => {
  const [threshold, setThreshold] = useState(defaultThreshold);
  const [inputValue, setInputValue] = useState(String(defaultThreshold));

  // Load the saved threshold from AsyncStorage when the component mounts
  useEffect(() => {
    const loadThreshold = async () => {
      try {
        const storedValue = await AsyncStorage.getItem(THRESHOLD_STORAGE_KEY);
        if (storedValue) {
          setThreshold(parseFloat(storedValue));
          setInputValue(storedValue);
        }
      } catch (error) {
        console.error("Failed to load threshold:", error);
      }
    };
    loadThreshold();
  }, []);

  // Save the new threshold value to AsyncStorage
  const saveThreshold = useCallback(async () => {
    const newThreshold = parseFloat(inputValue);
    if (!isNaN(newThreshold)) {
      setThreshold(newThreshold);
      try {
        await AsyncStorage.setItem(THRESHOLD_STORAGE_KEY, inputValue);
        Alert.alert(
          "Threshold Updated",
          `The new alert threshold is now ${newThreshold}°C.`,
        );
      } catch (e) {
        Alert.alert("Error", "Failed to save the threshold.");
      }
    } else {
      Alert.alert(
        "Invalid Input",
        "Please enter a valid number for the threshold.",
      );
    }
  }, [inputValue]);

  return { threshold, inputValue, setInputValue, saveThreshold };
};

/**
 * A custom hook to set up and manage the background fetch task.
 * @returns {string} The current status of the background task setup.
 */
const useBackgroundSetup = () => {
  const [status, setStatus] = useState("Initializing...");

  useEffect(() => {
    // If running in Expo Go, background tasks are not fully supported.
    if (isExpoGo) {
      setStatus("Background tasks are limited in Expo Go.");
      return;
    }

    // This function sets up everything needed for the background task.
    const setupBackgroundTask = async () => {
      // Request permissions for notifications
      const permissions = await Notifications.requestPermissionsAsync();
      if (permissions.status !== "granted") {
        setStatus("Notification permissions not granted.");
        return;
      }

      // Check if background fetch is restricted on the device
      const fetchStatus = await BackgroundFetch.getStatusAsync();
      if (fetchStatus === BackgroundFetch.BackgroundFetchStatus.Restricted) {
        setStatus("Background fetch is restricted on this device.");
        return;
      }

      // Register the background task if it's not already registered
      const isRegistered =
        await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK_NAME);
      if (!isRegistered) {
        await BackgroundFetch.registerTaskAsync(BACKGROUND_TASK_NAME, {
          minimumInterval: 15 * 60, // Run approximately every 15 minutes
          stopOnTerminate: false, // Keep running even if the app is closed
          startOnBoot: true, // Start the task when the device boots up
        });
        console.log("Background task registered successfully.");
      }
      setStatus("Background monitoring is active.");
    };

    setupBackgroundTask().catch((err) => {
      console.error("Background setup error:", err);
      setStatus("Failed to set up background task.");
    });
  }, []);

  return status;
};

// --- 5. Reusable UI Components -------------------------------------------------
/**
 * A styled container for grouping related settings.
 */
const SettingsGroup = ({ title, children }) => (
  <ThemedView style={styles.settingsGroup}>
    <ThemedText type="subtitle" style={styles.groupTitle}>
      {title}
    </ThemedText>
    {children}
  </ThemedView>
);

/**
 * A component to display the current temperature with dynamic styling.
 */
const TemperatureWidget = ({ temperature, error, threshold }) => {
  if (error) {
    return (
      <ThemedView style={[styles.temperatureWidget, styles.widgetError]}>
        <ThemedText style={styles.errorText}>⚠️ Error</ThemedText>
        <ThemedText style={styles.errorSubText}>{error}</ThemedText>
      </ThemedView>
    );
  }

  if (temperature === null) {
    return (
      <ThemedView style={[styles.temperatureWidget, styles.widgetNormal]}>
        <ThemedText style={[styles.tempValue, { color: COLORS.textSecondary }]}>
          Loading...
        </ThemedText>
      </ThemedView>
    );
  }

  const isOverThreshold = temperature > threshold;
  const widgetStyle = isOverThreshold
    ? styles.widgetAlert
    : styles.widgetNormal;
  const textColor = isOverThreshold ? COLORS.textLight : COLORS.textDark;

  return (
    <ThemedView style={[styles.temperatureWidget, widgetStyle]}>
      <View style={styles.tempReadingContainer}>
        <ThemedText style={[styles.tempValue, { color: textColor }]}>
          {temperature.toFixed(1)}°C
        </ThemedText>
      </View>
      <ThemedText style={[styles.tempLabel, { color: textColor }]}>
        {isOverThreshold ? "ALERT: HIGH TEMPERATURE" : "Status: Normal"}
      </ThemedText>
      <ThemedText style={[styles.tempSubLabel, { color: textColor }]}>
        Threshold: {threshold}°C
      </ThemedText>
    </ThemedView>
  );
};

// --- 6. Main Screen Component --------------------------------------------------
export default function HomeScreen() {
  // Use custom hooks to manage state and logic
  const { threshold, inputValue, setInputValue, saveThreshold } =
    useThreshold(40);
  const backgroundStatus = useBackgroundSetup();

  // State for live temperature and potential errors
  const [temperature, setTemperature] = useState(null);
  const [error, setError] = useState(null);

  // Effect for fetching temperature data when the app is in the foreground
  useEffect(() => {
    const fetchData = async () => {
      try {
        const response = await fetch(API_URL);
        if (!response.ok)
          throw new Error(`Server error (Status: ${response.status})`);

        const data = await response.json();
        if (data?.currentValue) {
          const tempValue = parseFloat(data.currentValue.slice(-5));
          if (isNaN(tempValue))
            throw new Error("Received invalid temperature data.");

          setTemperature(tempValue);
          setError(null); // Clear previous errors
        } else {
          throw new Error("Invalid data format from API.");
        }
      } catch (e) {
        setError(e.message || "Failed to fetch data.");
      }
    };

    fetchData(); // Fetch immediately on load
    const intervalId = setInterval(fetchData, 5000); // And then fetch every 5 seconds

    // Cleanup function: clear the interval when the component unmounts
    return () => clearInterval(intervalId);
  }, []);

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
      <SettingsGroup style={{ color: "black" }} title="Live Temperature 🌡️">
        <TemperatureWidget
          temperature={temperature}
          error={error}
          threshold={threshold}
        />
      </SettingsGroup>

      {/* Temperature Threshold Settings */}
      <SettingsGroup title="Alert Settings 🎯">
        <ThemedText style={styles.inputLabel}>
          Set alert threshold (°C)
        </ThemedText>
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
        </View>
        <TouchableOpacity style={styles.button} onPress={saveThreshold}>
          <Text style={styles.buttonText}>Set Threshold</Text>
        </TouchableOpacity>
      </SettingsGroup>

      {/* Background Monitoring Status */}
      <SettingsGroup title="System Status 📱">
        <ThemedText style={styles.statusText}>{backgroundStatus}</ThemedText>
        {isExpoGo && (
          <ThemedText style={styles.warningText}>
            For full background functionality, create a development build.
          </ThemedText>
        )}
      </SettingsGroup>
    </ScrollView>
  );
}

// --- 7. Styles -----------------------------------------------------------------
const COLORS = {
  primary: "#007AFF",
  success: "#34C759",
  danger: "#FF3B30",
  warning: "#FF9500",
  background: "#F2F2F7",
  card: "#FFFFFF",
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
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 5,
    elevation: 3,
  },
  groupTitle: {
    marginBottom: 12,
    fontWeight: "600",
  },
  // Temperature Widget Styles
  temperatureWidget: {
    borderRadius: 15,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 160,
    transition: "background-color 0.3s ease",
  },
  widgetNormal: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  widgetAlert: {
    backgroundColor: COLORS.danger,
  },
  widgetError: {
    backgroundColor: COLORS.warning,
  },
  tempReadingContainer: {
    alignItems: "center",
  },
  tempValue: {
    fontSize: 20,
    fontWeight: "bold",
  },
  tempLabel: {
    fontSize: 16,
    fontWeight: "600",
    marginTop: 8,
  },
  tempSubLabel: {
    fontSize: 14,
    opacity: 0.8,
    marginTop: 4,
  },
  errorText: {
    fontSize: 20,
    fontWeight: "bold",
    color: COLORS.textLight,
  },
  errorSubText: {
    fontSize: 14,
    color: COLORS.textLight,
    marginTop: 4,
  },
  // Threshold Input Styles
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
    height: 48,
    fontSize: 18,
    color: COLORS.textDark,
  },
  button: {
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 16,
  },
  buttonText: {
    color: COLORS.textLight,
    fontSize: 16,
    fontWeight: "600",
  },
  // Status Styles
  statusText: {
    fontSize: 15,
    color: COLORS.textSecondary,
    textAlign: "center",
  },
  warningText: {
    color: COLORS.warning,
    textAlign: "center",
    marginTop: 10,
    fontSize: 13,
  },
});
