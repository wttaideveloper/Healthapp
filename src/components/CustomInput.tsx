import { KeyboardTypeOptions, StyleSheet, Text, TextInput, View, ViewStyle } from "react-native";
import React, { SetStateAction } from "react";
import Font from "./CustomisedFont";
import Switch from "./Switch";
import { digitsOnly } from "./utils/validation";

type InputProps = {
  title?: string;
  placeHolder: string;
  value?: string;
  switchValue?: string;
  onChangeText?: (text: string) => void;
  toggleSwitch?: boolean;
  setValue?: React.Dispatch<SetStateAction<string>>;
  setSwitchValue?: React.Dispatch<SetStateAction<string>>;
  style?: ViewStyle; // React Native style (not the DOM's React.CSSProperties): it styles the input's bordered container
  title1?: string;
  title2?: string;
  switchColor?: [string, string, ...string[]];
  type?: KeyboardTypeOptions; // the TextInput keyboard: default | numeric | phone-pad | ...
};

const CustomInput: React.FC<InputProps> = ({
  title = "",
  placeHolder = "",
  setValue,
  value,
  onChangeText,
  toggleSwitch = false,
  style = {},
  title1,
  title2,
  switchColor = ["#0F9AD1", "#2E589D"],
  setSwitchValue,
  switchValue,
  type = "default"
}) => {
  const digitsOnlyField = type === "number-pad";
  const handleChange = (text: string) => {
    onChangeText?.(digitsOnlyField ? digitsOnly(text) : text);
  };

  return (
    <View
      style={{ flexDirection: "row", justifyContent: "center", width: "100%" }}
    >
      <View
        style={{
          flexDirection: "column",
          justifyContent: "center",
          width: "100%",
          gap: 10,
        }}
      >
        {toggleSwitch && (
          <Switch
            switchColor={switchColor}
            title1={title1}
            title2={title2}
            setValue={setSwitchValue}
            value={switchValue}
            style={{width:"60%"}}
          ></Switch>
        )}
        <Font style={{ fontSize: 16, fontWeight: 400 }} text={title}></Font>
        <View
          style={[
            { borderWidth: 1, borderColor: "#dfe9f0", borderRadius: 99999 },
            style,
          ]}
        >
          <TextInput
            value={value}
            placeholder={placeHolder}
            placeholderTextColor={"#b2b2b2"}
            keyboardType={type}
            inputMode={type === "phone-pad" ? "tel" : digitsOnlyField ? "numeric" : undefined}
            onChangeText={handleChange}
            style={[{ padding: 10 }]}
          />
        </View>
      </View>
    </View>
  );
};

export default CustomInput;

const styles = StyleSheet.create({});
