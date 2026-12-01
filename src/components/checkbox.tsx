import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import React from "react";
import { icons } from "./images";
// import RemixIcon from "react-native-remix-icon";

type CheckBoxProps = {
  type?: string;
  value?: boolean;
  setValue?: (val: boolean) => void;
};

const CheckBox: React.FC<CheckBoxProps> = ({
  type,
  value = false,
  setValue,
}) => {
  // Without setValue the box only shows a state inside a tappable card (gender, interests): it
  // must then not be a touch target itself, or a tap landing on it is swallowed and the card's own
  // press never fires. When it does handle presses, 14px is far too small to hit on a phone, so
  // hitSlop widens the touch area to ~44px without changing how it looks.
  const interactive = typeof setValue === "function";
  return (
    <View>
      <TouchableOpacity
        disabled={!interactive}
        hitSlop={interactive ? { top: 15, bottom: 15, left: 15, right: 15 } : undefined}
        accessible={interactive}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: value }}
        style={{
          width: 14,
          height: 14,
          borderRadius: type == "circle" ? 99999 : 4,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: value ? "green" : "white",
          borderWidth:1,
          borderColor:"#93a1b9"
        }}
        onPress={() => setValue && setValue(!value)}
      >
        {value ? (
          <Image
            source={icons.check}
            style={{
              width: 9,
              height: 7,
            }}
          ></Image>
        ) : null}
      </TouchableOpacity>
    </View>
  );
};

export default CheckBox;

const styles = StyleSheet.create({});
